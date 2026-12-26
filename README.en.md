# PDF Studio for schools

[Open PDF Studio](https://web-0.github.io/pdf-studio/?lang=en) · [Tour the tools](https://web-0.github.io/pdf-studio/about/) · [한국어](README.md)

[![PDF Studio workspace with file selection, tool categories and favorites](assets/studio-en.png)](https://web-0.github.io/pdf-studio/about/)

Prepare class handouts with 70 tools for Hangul documents, PDFs and images. Drop files on the home page to see actions for the whole selection. Open Word, Excel and text files one at a time. Documents are processed in your browser. Some tools download libraries, fonts or language data when you first open them.

## Make your first handout

1. [Open two practice sheets](https://web-0.github.io/pdf-studio/?lang=en&demo=orbit#/merge). The browser generates both pages locally.
2. Put **Orbits** before **Notes** and choose **Merge files**.
3. Download the two-page PDF. To save paper, open [multiple pages per sheet](https://web-0.github.io/pdf-studio/?lang=en#/nup) and add your download.

The header remembers your language choice in this browser. Save your work before switching languages, since the tool will reload. Language links override your preference for that visit. They change the interface and leave document text alone.

## Run locally

From the repository root, run `npm start` and open [the English app](http://localhost:4173/?lang=en) or [the introduction](http://localhost:4173/about/). You need Python 3 for the local server. No build step is required.

Run `npm run check` and `npm test` with a recent Node.js release. Open [the browser checks](http://localhost:4173/tests/browser.html) in a fresh browser profile and start the suite. See the [Korean guide](README.md) for library and asset details.

[Merge files](https://web-0.github.io/pdf-studio/?lang=en#/merge) accepts HWP, HWPX, PDFs and photos in the same list. HWP pages become images. Check line breaks before distributing a packet.

[Batch HWP conversion](https://web-0.github.io/pdf-studio/?lang=en#/hwp-batch) exports a PDF or plain text file per document, or a PNG per selected page. Download the results together as a ZIP.

[Images to HWPX](https://web-0.github.io/pdf-studio/?lang=en#/image-to-hwpx) puts one photo on each page. Optional headings use photo numbers or file names and remain editable as text.

[Fill an HWP template](https://web-0.github.io/pdf-studio/?lang=en#/hwp-copies) makes a separate HWPX file for each line. Enter the exact placeholder, such as `{{class}}`, then one class name per line. Check the formatting before sharing.

With Chrome and playwright-core available, run `node tests/start.cjs http://localhost:4173/` against the local site. It checks a three-format PDF merge, sidebar navigation, selection and file handoff at five screen widths. The recent list stores tool IDs only.
