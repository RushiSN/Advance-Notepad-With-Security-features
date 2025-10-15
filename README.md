RSN Notes — Advanced Notepad with Security Features

Live Demo
 · Demo captured from the project page. 
rushisn.github.io

Overview

RSN Notes is a single-page, client-side advanced notepad app with support for Markdown, tags, pinning, trash bin, import/export, and privacy features for hidden notes. It’s lightweight and ideal for quickly creating and managing notes in the browser.

Key Features

Create and edit notes with Markdown support.

Hidden Notes: mark notes as hidden and protect with a password prompt.

Pin Notes to keep important items at the top.

Tags (comma-separated) and quick tag filtering.

Trash Bin with ability to recover or permanently delete notes.

Export / Import notes (backup/restore JSON).

Theme toggle (light/dark) and simple counters (Total, Pinned, Hidden, Tags).

Works entirely in-browser (static, no server required). 
rushisn.github.io

Demo

Open the live demo here:
https://rushisn.github.io/Advance-Notepad-With-Security-features/
 
rushisn.github.io

Tech Stack

Plain HTML5, CSS3 and JavaScript (Vanilla JS)

Client-side storage (localStorage / Indexed storage patterns — app is static on GitHub Pages)

Installation / Run Locally

Clone the repository:

git clone https://github.com/rushisn/Advance-Notepad-With-Security-features.git
cd Advance-Notepad-With-Security-features


As this is a static site, you can open index.html directly in your browser, or run a simple local server (recommended):

# Using Python 3
python -m http.server 8000
# then open http://localhost:8000 in your browser


Start using the app: create notes, test hidden notes, export/import JSON.

Usage Notes

To create a new note: click New Note, add Title, Content (Markdown supported), Tags, and Save.

To mark a note as hidden, check Make this a hidden note while saving; hidden notes require a password to view.

Use Export to download your notes as JSON and Import to restore them from a JSON file.

Use Trash Bin to view deleted notes; you can restore or permanently delete them. 
rushisn.github.io

Security & Limitations (Important)

Hidden notes are protected by a client-side password prompt. Because the app runs entirely in the browser (static client-side), this is not equivalent to server-side encryption. Do not store highly sensitive secrets (bank details, passwords, etc.) here unless you implement server-side encryption or stronger client-side encryption.

Local backups via Export are recommended for safe storage.

If you want stronger security, consider:

Implementing client-side AES encryption for note contents with password-derived keys.

Adding server-side encrypted storage (with secure authentication) for synced backups.

Contributing

Contributions, bug reports, and feature requests are welcome!

Fork the repo.

Create a feature branch: git checkout -b feat/your-feature

Commit changes and open a Pull Request.

Suggested Improvements

Add optional client-side encryption (AES) for hidden notes.

Add user authentication & server-side encrypted storage (for syncing across devices).

Add search & filter by tag content.

Add rich editor toolbar for Markdown formatting preview.


Copyright (c) 2025 Rushikesh Naik
