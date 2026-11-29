# NetHunt Academy

A free beginner course from **Pass Protocol**. It teaches new analysts to use Python, pandas, and simple statistics to baseline network traffic and hunt for anomalies.

No programming experience is needed. Every line of code is explained before you write it yourself. Work along in the in-browser **NetHunt Lab** (no install required) or in Jupyter on your own computer.

This repository is the **student** package. It does **not** include the instructor answer key or notebook solutions.

## What’s in this repo

| Path | Contents |
|---|---|
| `index.html` | Course landing page |
| `lab/` | NetHunt Lab web app (in-browser Python via Pyodide) |
| `workbook/` | Student workbook as PDF, Word, and HTML |
| `notebooks/` | Student Jupyter notebooks, `nethunt_helpers.py`, and the sample CSVs |
| `data/` | `conn.csv` and `dns.csv` |

Narrated videos are hosted on the Pass Protocol YouTube channel. After the playlist is published, replace `{PLAYLIST_URL}` in `index.html`.

## GitHub Pages

This site is set up to be served from the repository root, including from a project site such as `https://<user>.github.io/<repo>/`.

1. Push this repository to GitHub (this bundle is ready to push; it has not been published from here).
2. In the repo: **Settings → Pages → Build and deployment**. Source: **Deploy from a branch**. Branch: `main` (or `master`), folder: `/ (root)`.
3. Wait for the site to go live, then:
   - Replace `{PLAYLIST_URL}` in `index.html` with the public YouTube playlist URL.
   - Use the Pages URL as `{SITE_URL}` in the YouTube video descriptions (for example `https://<user>.github.io/<repo>/`).

The file `.nojekyll` tells GitHub Pages not to process the site with Jekyll, so folders like `lab/downloads` and files that start with an underscore are served as-is.

The lab uses only relative paths (`js/…`, `css/…`, `data/conn.csv`). Open it at `lab/` with the trailing slash (the landing page already links that way). A small script in `lab/index.html` adds the slash if someone visits `/lab` without it, so the Web Worker and CSV fetches still resolve correctly.

The Python runtime (Pyodide, with pandas, NumPy, and matplotlib) and the editor libraries load from public CDNs on first use, then the browser caches them. An internet connection is required for that first load.

## Local preview

From the *parent* of this folder, so the URL looks like a project site:

```bash
python3 -m http.server 8000
```

Then open `http://127.0.0.1:8000/<folder-name>/` and `http://127.0.0.1:8000/<folder-name>/lab/`.

## License and data

The sample logs are synthetic (RFC 5737 documentation address space, reserved `.example` DNS names). They are not recordings of a real network.
