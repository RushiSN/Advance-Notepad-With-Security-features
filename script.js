// IndexedDB Setup
const DB_NAME = 'ZenNotesDB';
const DB_VERSION = 1;
let db;

// Initialize IndexedDB
async function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
            db = request.result;
            resolve(db);
        };

        request.onupgradeneeded = (event) => {
            db = event.target.result;

            // Notes store
            if (!db.objectStoreNames.contains('notes')) {
                const notesStore = db.createObjectStore('notes', { keyPath: 'id', autoIncrement: true });
                notesStore.createIndex('title', 'title', { unique: false });
                notesStore.createIndex('tags', 'tags', { unique: false, multiEntry: true });
                notesStore.createIndex('hidden', 'hidden', { unique: false });
                notesStore.createIndex('deleted', 'deleted', { unique: false });
                notesStore.createIndex('pinned', 'pinned', { unique: false });
            }

            // Settings store
            if (!db.objectStoreNames.contains('settings')) {
                const settingsStore = db.createObjectStore('settings', { keyPath: 'key' });
                // Initialize default settings
                settingsStore.add({ key: 'theme', value: 'light' });
                settingsStore.add({ key: 'passwordHash', value: null });
            }
        };
    });
}

// Note class
class Note {
    constructor(title, content, tags = [], hidden = false, pinned = false) {
        this.title = title;
        this.content = content;
        this.tags = tags;
        this.hidden = hidden;
        this.pinned = pinned;
        this.deleted = false;
        this.createdAt = new Date().toISOString();
        this.updatedAt = new Date().toISOString();
    }
}

// State management
let notes = [];
let filteredNotes = [];
let currentFilter = '';
let selectedTags = new Set();
let isHiddenNotesUnlocked = false;
let currentSection = 'regular';
let autoSaveTimers = {};

// Password utilities
async function hashPassword(password) {
    const encoder = new TextEncoder();
    const data = encoder.encode(password);
    const hash = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hash))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
}

async function setPassword(password) {
    const hash = await hashPassword(password);
    const transaction = db.transaction(['settings'], 'readwrite');
    const store = transaction.objectStore('settings');
    await store.put({ key: 'passwordHash', value: hash });
}

async function verifyPassword(password) {
    const hash = await hashPassword(password);
    const transaction = db.transaction(['settings'], 'readonly');
    const store = transaction.objectStore('settings');
    const result = await store.get('passwordHash').onsuccess;
    const storedHash = await new Promise(resolve => {
        store.get('passwordHash').onsuccess = (e) => resolve(e.target.result?.value);
    });
    return hash === storedHash;
}

async function hasPassword() {
    const transaction = db.transaction(['settings'], 'readonly');
    const store = transaction.objectStore('settings');
    return new Promise(resolve => {
        store.get('passwordHash').onsuccess = (e) => {
            resolve(e.target.result?.value !== null);
        };
    });
}

// Database operations
async function saveNote(note) {
    const transaction = db.transaction(['notes'], 'readwrite');
    const store = transaction.objectStore('notes');
    note.updatedAt = new Date().toISOString();
    const request = note.id ? store.put(note) : store.add(note);

    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function deleteNoteFromDB(id) {
    const transaction = db.transaction(['notes'], 'readwrite');
    const store = transaction.objectStore('notes');
    return store.delete(id);
}

async function getAllNotes() {
    const transaction = db.transaction(['notes'], 'readonly');
    const store = transaction.objectStore('notes');
    const request = store.getAll();

    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function getNote(id) {
    const transaction = db.transaction(['notes'], 'readonly');
    const store = transaction.objectStore('notes');
    const request = store.get(id);

    return new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

// Theme management
async function setTheme(theme) {
    document.body.setAttribute('data-theme', theme);
    document.body.classList.toggle('anime-theme', theme === 'anime');

    // Update active theme button
    document.querySelectorAll('.theme-btn').forEach(btn => btn.classList.remove('active'));
    const themeButtons = document.querySelectorAll('.theme-btn');
    if (theme === 'light') themeButtons[0]?.classList.add('active');
    if (theme === 'dark') themeButtons[1]?.classList.add('active');
    if (theme === 'anime') themeButtons[2]?.classList.add('active');

    // Save theme preference
    const transaction = db.transaction(['settings'], 'readwrite');
    const store = transaction.objectStore('settings');
    store.put({ key: 'theme', value: theme });
}

async function loadTheme() {
    const transaction = db.transaction(['settings'], 'readonly');
    const store = transaction.objectStore('settings');

    return new Promise(resolve => {
        store.get('theme').onsuccess = (e) => {
            const theme = e.target.result?.value || 'light';
            setTheme(theme);
            resolve(theme);
        };
    });
}

// UI Rendering
function renderNotes() {
    const notesGrid = document.getElementById('notesGrid');
    const trashGrid = document.getElementById('trashGrid');

    if (!notesGrid || !trashGrid) return;

    // Clear grids
    notesGrid.innerHTML = '';
    trashGrid.innerHTML = '';

    // Filter notes based on current view
    let notesToRender = notes.filter(note => {
        // Hide hidden notes unless unlocked
        if (note.hidden && !isHiddenNotesUnlocked) return false;

        // Apply search filter
        if (currentFilter) {
            const searchLower = currentFilter.toLowerCase();
            const matchesSearch =
                note.title.toLowerCase().includes(searchLower) ||
                note.content.toLowerCase().includes(searchLower) ||
                note.tags.some(tag => tag.toLowerCase().includes(searchLower));
            if (!matchesSearch) return false;
        }

        // Apply tag filter
        if (selectedTags.size > 0) {
            const hasSelectedTag = note.tags.some(tag => selectedTags.has(tag));
            if (!hasSelectedTag) return false;
        }

        return true;
    });

    // Separate regular and deleted notes
    const regularNotes = notesToRender.filter(n => !n.deleted);
    const trashedNotes = notesToRender.filter(n => n.deleted);

    // Sort notes (pinned first, then by updated date)
    regularNotes.sort((a, b) => {
        if (a.pinned && !b.pinned) return -1;
        if (!a.pinned && b.pinned) return 1;
        return new Date(b.updatedAt) - new Date(a.updatedAt);
    });

    // Render regular notes
    regularNotes.forEach(note => {
        const noteCard = createNoteCard(note);
        notesGrid.appendChild(noteCard);
    });

    // Render trashed notes
    trashedNotes.forEach(note => {
        const noteCard = createNoteCard(note, true);
        trashGrid.appendChild(noteCard);
    });

    // Show/hide trash section
    const trashSection = document.getElementById('trashSection');
    if (trashSection) {
        trashSection.style.display = currentSection === 'trash' ? 'block' : 'none';
    }

    // Update stats
    updateStats();

    // Update tag filter
    updateTagFilter();
}

function createNoteCard(note, isTrash = false) {
    const card = document.createElement('div');
    card.className = 'note-card';
    if (note.pinned && !isTrash) card.classList.add('pinned');
    card.dataset.noteId = note.id;

    const noteHeader = document.createElement('div');
    noteHeader.className = 'note-header';

    const noteTitle = document.createElement('div');
    noteTitle.className = 'note-title';
    noteTitle.contentEditable = !isTrash;
    noteTitle.textContent = note.title;
    noteTitle.dataset.field = 'title';

    const noteActions = document.createElement('div');
    noteActions.className = 'note-actions';

    if (!isTrash) {
        // Pin button
        const pinBtn = document.createElement('button');
        pinBtn.className = 'note-btn';
        pinBtn.innerHTML = note.pinned ? '📌' : '📍';
        pinBtn.onclick = () => togglePin(note.id);
        noteActions.appendChild(pinBtn);

        // Hide button
        const hideBtn = document.createElement('button');
        hideBtn.className = 'note-btn';
        hideBtn.innerHTML = note.hidden ? '🔓' : '🔒';
        hideBtn.onclick = () => toggleHidden(note.id);
        noteActions.appendChild(hideBtn);

        // Delete button
        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'note-btn';
        deleteBtn.innerHTML = '🗑️';
        deleteBtn.onclick = () => deleteNote(note.id);
        noteActions.appendChild(deleteBtn);
    } else {
        // Restore button
        const restoreBtn = document.createElement('button');
        restoreBtn.className = 'note-btn';
        restoreBtn.innerHTML = '♻️';
        restoreBtn.onclick = () => restoreNote(note.id);
        noteActions.appendChild(restoreBtn);

        // Permanent delete button
        const permDeleteBtn = document.createElement('button');
        permDeleteBtn.className = 'note-btn';
        permDeleteBtn.innerHTML = '❌';
        permDeleteBtn.onclick = () => permanentlyDeleteNote(note.id);
        noteActions.appendChild(permDeleteBtn);
    }

    noteHeader.appendChild(noteTitle);
    noteHeader.appendChild(noteActions);

    const noteContent = document.createElement('div');
    noteContent.className = 'note-content';
    noteContent.contentEditable = !isTrash;
    noteContent.innerHTML = renderMarkdown(note.content);
    noteContent.dataset.field = 'content';
    noteContent.dataset.rawContent = note.content;

    const noteTags = document.createElement('div');
    noteTags.className = 'note-tags';
    if (note.tags && note.tags.length > 0) {
        note.tags.forEach(tag => {
            const tagChip = document.createElement('span');
            tagChip.className = 'note-tag';
            tagChip.textContent = tag;
            noteTags.appendChild(tagChip);
        });
    }

    const noteDate = document.createElement('div');
    noteDate.className = 'note-date';
    noteDate.textContent = `Updated: ${new Date(note.updatedAt).toLocaleString()}`;

    card.appendChild(noteHeader);
    card.appendChild(noteContent);
    card.appendChild(noteTags);
    card.appendChild(noteDate);

    // Add inline editing listeners
    if (!isTrash) {
        noteTitle.addEventListener('input', () => handleInlineEdit(note.id, 'title', noteTitle.textContent));
        noteContent.addEventListener('input', () => handleInlineEdit(note.id, 'content', noteContent.textContent));

        // Prevent markdown rendering on edit
        noteContent.addEventListener('focus', () => {
            noteContent.textContent = noteContent.dataset.rawContent || note.content;
        });

        noteContent.addEventListener('blur', () => {
            noteContent.innerHTML = renderMarkdown(noteContent.textContent);
            noteContent.dataset.rawContent = noteContent.textContent;
        });
    }

    return card;
}

// Inline editing with auto-save
function handleInlineEdit(noteId, field, value) {
    // Clear existing timer for this note
    if (autoSaveTimers[noteId]) {
        clearTimeout(autoSaveTimers[noteId]);
    }

    // Set new timer for auto-save
    autoSaveTimers[noteId] = setTimeout(async () => {
        const note = notes.find(n => n.id === noteId);
        if (note) {
            note[field] = value;
            note.updatedAt = new Date().toISOString();
            await saveNote(note);

            // Update tag filter if content might contain new tags
            if (field === 'content') {
                updateTagFilter();
            }
        }
    }, 1000); // Auto-save after 1 second of inactivity
}

// Note operations
async function saveNewNote() {
    const title = document.getElementById('noteTitle').value || 'Untitled Note';
    const content = document.getElementById('noteContent').value || '';
    const tagsInput = document.getElementById('noteTags').value;
    const hidden = document.getElementById('noteHidden').checked;
    const pinned = document.getElementById('notePinned').checked;

    const tags = tagsInput ? tagsInput.split(',').map(t => t.trim()).filter(t => t) : [];

    const note = new Note(title, content, tags, hidden, pinned);
    const id = await saveNote(note);
    note.id = id;
    notes.push(note);

    renderNotes();
    closeModal();

    // Clear form
    document.getElementById('noteTitle').value = '';
    document.getElementById('noteContent').value = '';
    document.getElementById('noteTags').value = '';
    document.getElementById('noteHidden').checked = false;
    document.getElementById('notePinned').checked = false;
}

async function deleteNote(id) {
    const note = notes.find(n => n.id === id);
    if (note) {
        // Animate deletion
        const card = document.querySelector(`[data-note-id="${id}"]`);
        if (card) {
            card.classList.add('deleting');
            setTimeout(async () => {
                note.deleted = true;
                await saveNote(note);
                renderNotes();
            }, 500);
        } else {
            note.deleted = true;
            await saveNote(note);
            renderNotes();
        }
    }
}

async function restoreNote(id) {
    const note = notes.find(n => n.id === id);
    if (note) {
        note.deleted = false;
        await saveNote(note);
        renderNotes();
    }
}

async function permanentlyDeleteNote(id) {
    if (confirm('Are you sure you want to permanently delete this note?')) {
        await deleteNoteFromDB(id);
        notes = notes.filter(n => n.id !== id);
        renderNotes();
    }
}

async function togglePin(id) {
    const note = notes.find(n => n.id === id);
    if (note) {
        note.pinned = !note.pinned;
        await saveNote(note);
        renderNotes();
    }
}

async function toggleHidden(id) {
    const note = notes.find(n => n.id === id);
    if (note) {
        if (!note.hidden) {
            // Check if password is set
            const hasPwd = await hasPassword();
            if (!hasPwd) {
                const password = prompt('Set a password for hidden notes:');
                if (password) {
                    await setPassword(password);
                } else {
                    return;
                }
            }
        }
        note.hidden = !note.hidden;
        await saveNote(note);
        renderNotes();
    }
}

async function emptyTrash() {
    if (confirm('Are you sure you want to permanently delete all notes in trash?')) {
        const trashedNotes = notes.filter(n => n.deleted);
        for (const note of trashedNotes) {
            await deleteNoteFromDB(note.id);
        }
        notes = notes.filter(n => !n.deleted);
        renderNotes();
    }
}

// Search and filter
function searchNotes(query) {
    currentFilter = query;
    renderNotes();
}

function filterBySection(section) {
    currentSection = section;
    renderNotes();
}

function updateTagFilter() {
    const tagFilter = document.getElementById('tagFilter');
    if (!tagFilter) return;

    // Collect all tags
    const allTags = new Set();
    notes.forEach(note => {
        if (!note.deleted && (!note.hidden || isHiddenNotesUnlocked)) {
            note.tags.forEach(tag => allTags.add(tag));
        }
    });

    // Clear and rebuild filter
    tagFilter.innerHTML = '';

    allTags.forEach(tag => {
        const chip = document.createElement('div');
        chip.className = 'tag-chip';
        chip.textContent = tag;
        if (selectedTags.has(tag)) {
            chip.classList.add('active');
        }
        chip.onclick = () => toggleTagFilter(tag);
        tagFilter.appendChild(chip);
    });
}

function toggleTagFilter(tag) {
    if (selectedTags.has(tag)) {
        selectedTags.delete(tag);
    } else {
        selectedTags.add(tag);
    }
    renderNotes();
}

// Hidden notes access
async function accessHiddenNotes() {
    const hasPwd = await hasPassword();

    if (!hasPwd) {
        // First time - set password
        const modal = document.getElementById('passwordModal');
        const title = document.getElementById('passwordModalTitle');
        const label = document.getElementById('passwordLabel');

        title.textContent = 'Set Password for Hidden Notes';
        label.textContent = 'Create a password';
        modal.classList.add('show');
        modal.dataset.mode = 'set';
    } else if (!isHiddenNotesUnlocked) {
        // Verify password
        const modal = document.getElementById('passwordModal');
        const title = document.getElementById('passwordModalTitle');
        const label = document.getElementById('passwordLabel');

        title.textContent = 'Access Hidden Notes';
        label.textContent = 'Enter password';
        modal.classList.add('show');
        modal.dataset.mode = 'verify';
    } else {
        // Already unlocked - lock again
        isHiddenNotesUnlocked = false;
        renderNotes();
        alert('Hidden notes locked');
    }
}

async function submitPassword() {
    const modal = document.getElementById('passwordModal');
    const input = document.getElementById('passwordInput');
    const error = document.getElementById('passwordError');
    const password = input.value;

    if (!password) return;

    if (modal.dataset.mode === 'set') {
        await setPassword(password);
        alert('Password set successfully!');
        closePasswordModal();
    } else {
        const isValid = await verifyPassword(password);
        if (isValid) {
            isHiddenNotesUnlocked = true;
            renderNotes();
            closePasswordModal();
        } else {
            error.style.display = 'block';
            setTimeout(() => {
                error.style.display = 'none';
            }, 3000);
        }
    }
}

function closePasswordModal() {
    const modal = document.getElementById('passwordModal');
    const input = document.getElementById('passwordInput');
    const error = document.getElementById('passwordError');

    modal.classList.remove('show');
    input.value = '';
    error.style.display = 'none';
}

// Modal controls
function showNewNoteModal() {
    document.getElementById('noteModal').classList.add('show');
}

function closeModal() {
    document.getElementById('noteModal').classList.remove('show');
}

function togglePreview() {
    const content = document.getElementById('noteContent');
    const preview = document.getElementById('markdownPreview');

    if (preview.style.display === 'none') {
        preview.style.display = 'block';
        preview.innerHTML = renderMarkdown(content.value);
        content.style.display = 'none';
    } else {
        preview.style.display = 'none';
        content.style.display = 'block';
    }
}

// Markdown rendering
function renderMarkdown(text) {
    if (!text) return '';

    let html = text;

    // Headers
    html = html.replace(/^### (.*$)/gim, '<h3>$1</h3>');
    html = html.replace(/^## (.*$)/gim, '<h2>$1</h2>');
    html = html.replace(/^# (.*$)/gim, '<h1>$1</h1>');

    // Bold
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    // Italic
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');

    // Links
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank">$1</a>');

    // Code blocks
    html = html.replace(/```([^`]+)```/g, '<pre><code>$1</code></pre>');

    // Inline code
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

    // Blockquotes
    html = html.replace(/^> (.*$)/gim, '<blockquote>$1</blockquote>');

    // Line breaks
    html = html.replace(/\n/g, '<br>');

    return html;
}

// Export/Import
function exportNotes() {
    const exportData = {
        notes: notes.filter(n => !n.deleted),
        exportDate: new Date().toISOString(),
        version: '1.0'
    };

    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zen-notes-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
}

async function importNotes(event) {
    const file = event.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const data = JSON.parse(e.target.result);
            const importedNotes = data.notes || data;

            for (const note of importedNotes) {
                // Remove ID to create new entries
                delete note.id;
                const id = await saveNote(note);
                note.id = id;
                notes.push(note);
            }

            renderNotes();
            alert(`Successfully imported ${importedNotes.length} notes!`);
        } catch (error) {
            alert('Error importing notes: ' + error.message);
        }
    };
    reader.readAsText(file);

    // Reset file input
    event.target.value = '';
}

// Stats
function updateStats() {
    const totalNotes = notes.filter(n => !n.deleted).length;
    const pinnedNotes = notes.filter(n => !n.deleted && n.pinned).length;
    const hiddenNotes = notes.filter(n => !n.deleted && n.hidden).length;

    const allTags = new Set();
    notes.filter(n => !n.deleted).forEach(note => {
        note.tags.forEach(tag => allTags.add(tag));
    });

    document.getElementById('totalNotes').textContent = totalNotes;
    document.getElementById('pinnedNotes').textContent = pinnedNotes;
    document.getElementById('hiddenNotes').textContent = hiddenNotes;
    document.getElementById('totalTags').textContent = allTags.size;
}

// Initialize app
async function init() {
    try {
        await initDB();
        await loadTheme();
        notes = await getAllNotes();
        renderNotes();

        // Add ESC key listener for modals
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                closeModal();
                closePasswordModal();
            }
        });

        // Click outside modal to close
        document.getElementById('noteModal').addEventListener('click', (e) => {
            if (e.target.id === 'noteModal') {
                closeModal();
            }
        });

        document.getElementById('passwordModal').addEventListener('click', (e) => {
            if (e.target.id === 'passwordModal') {
                closePasswordModal();
            }
        });

        console.log('Zen Notes initialized successfully!');
    } catch (error) {
        console.error('Error initializing app:', error);
    }
}

// Start the app when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

// Make functions globally available for HTML onclick handlers
window.setTheme = setTheme;
window.showNewNoteModal = showNewNoteModal;
window.closeModal = closeModal;
window.saveNewNote = saveNewNote;
window.searchNotes = searchNotes;
window.filterBySection = filterBySection;
window.exportNotes = exportNotes;
window.importNotes = importNotes;
window.accessHiddenNotes = accessHiddenNotes;
window.submitPassword = submitPassword;
window.closePasswordModal = closePasswordModal;
window.togglePreview = togglePreview;
window.emptyTrash = emptyTrash;