# Fileply user guide

[Back to the README](../README.en.md) · [Open the workspace](https://fileply.kr/?lang=en) · [한국어](guide.ko.md)

[Work with a selection](#work-with-a-selection) · [Rename files](#rename-files) · [Storage cleanup](#storage-cleanup) · [Settings and folders](#settings-and-folders) · [Meet an attachment limit](#meet-an-attachment-limit) · [Batch conversion and ZIP files](#batch-conversion-and-zip-files) · [Hangul and Word documents](#hangul-and-word-documents) · [Scans and tables](#scans-and-tables) · [Images and graphics](#images-and-graphics) · [Review before sharing](#review-before-sharing) · [Video and audio](#video-and-audio) · [Drawings and other files](#drawings-and-other-files)

## Work with a selection

On the home screen, drop files anywhere or paste a copied screenshot with **Ctrl+V** or **⌘V**. When the search field has focus, paste edits the query.

Resume the current selection from the home screen. Picking new files starts a separate selection. **Clear** keeps files in the tray. Expand **More tools** for additional suggestions.

- Hangul documents, PDFs and photos each open a page where every task and format keeps its place. For other formats, mixed selections and **Work files**, top picks use the file types, count, sizes and names on this device. A large PDF can put compression first. Names such as “scan” and “screenshot” can bring text recognition to the top.
- For a mixed selection, choose a file type to work with that subset. **All** restores the original order. **Convert**, **Edit** and **Privacy** appear when relevant.
- Use the search box to find a task such as signing or extracting text. Matches that take the whole selection appear first. Other tools open separately. After export, the last task helps determine what to suggest next.

Drop two photos or PDFs on the home screen to compare them. For a single converted photo, choose **Compare original** while its source is in the tray. Choose **Compare** on a paired photo or PDF result, or select two images or PDFs in **Work files**. View them side by side, move the divider in **Overlay**, or step through PDFs. These are scaled previews. Password-protected PDFs are unavailable in this view.

Use **Work files** in the header to add files, reuse originals and results from the shared file picker and result view, or download a selection as a ZIP. To use another tool, open its main file picker screen and choose **Work files**. An import button appears when that picker can accept the full selection. Removing a file from this list leaves the open editor unchanged. The language button carries files and selection order through a one-time, in-memory handoff in this tab. The handoff expires after 30 seconds. If it cannot start, Fileply keeps your current view open. Save results before reloading or closing the tab.

Switching languages keeps the selected files but can interrupt a task. Save your edits first.

## Rename files

On Windows, install or update Fileply through [Microsoft Store](https://apps.microsoft.com/detail/9P96N0CDM12D). In **version 2.2.2.0 or later**, select HOX or ODT files in File Explorer and press `/` to rename them in Fileply. In the [web app](https://fileply.kr/?lang=en) or an older version, use **Choose files** or drag the files into the workspace.

If you’re switching from the standalone app to the Store version, export any notes and attachments you want to keep first. The two apps use separate storage.

[Clean up official document names](https://fileply.kr/?lang=en#/official-rename) removes the sender and document number from Korean filenames while keeping parentheses in the title.

`여의도중_융합교육(STEAM) 연수 안내 [여의도중-123 (본문)].pdf` → `융합교육(STEAM) 연수 안내.pdf`

When the document number comes at the end, Fileply also removes everything through the first underscore. Turn off **Remove prefix** if that text belongs to the title. To retain attachment numbers, set **Document type labels** to **Keep attachment labels**. **Keep the number without the body label** retains the document number as well.

For other files, open the [Batch rename](https://fileply.kr/?lang=en#/batch-rename) tab, choose **Select a range** and drag over the text to keep in a sample filename. Use **Custom rules** to replace text or add a prefix or suffix.

Both tabs save copies with the original contents and extensions. Review the **New name** column. Fileply numbers duplicate names and includes unchanged files in the ZIP. Remove any files you want to exclude. For a single official document, choose **Save one copy** to skip the ZIP.

## Storage cleanup

In **Storage cleanup**, choose **Try an example** to practice selecting, moving, restoring and deleting simulated files.

### Analyze and clean a computer

Save open documents and quit browsers and the apps you want to clean. **Open desktop cleanup** opens the window and waits for you to start a scan.

- **Mac** — Choose **File → Storage cleanup → This Mac** and start analysis. Choose an internal volume and review caches and diagnostics or unfinished downloads. Filter to one app to select up to 50 generated cache files. Move checked items to Trash after reviewing their paths. Move only one unfinished download at a time. Check whether you need to restore anything before emptying Trash.
- **Windows** — Right-click the Fileply tray icon and choose **Storage cleanup → Analyze PC**. Scan all local fixed drives or one drive. Check individual cleanup candidates, review your choices in the next window and confirm the move to holding. Scan held files to restore. Only eligible NTFS files held in this window can be permanently deleted after revalidation and typed confirmation. Downloads on a separate drive may only be available for review in Explorer.
- **Web** — Choose **Computer → Measure a folder**. Open a subfolder and choose **Review cleanup**. Fileply rechecks the sizes and timestamps of candidates previously measured at this location. Rules and minimum ages from **System & apps → App rules** apply. Moving to holding requires a compatible browser and explicit write access. Choose **Back to usage** to rescan for new files.

Disk usage includes files you need. Permissions and scan limits can leave items unmeasured. Folder totals and large files cannot be selected for removal from the usage list. Use your OS storage settings for protected system files. Trash and holding folders still occupy space.

Moving partial downloads can prevent resuming them. Held partial downloads are restore-only on Windows and the web. Only restore files you placed in holding yourself. Avoid editing or syncing the same folders during a move. Fileply cannot prevent every change by other programs after the final checks.

### System and app caches

Close the relevant apps and choose a category or app in the desktop cleanup window. Review totals and paths before selecting items. Mac moves items to Trash. Windows uses a Fileply holding folder. Cache paths vary by app version and installation. See the [Mac menu](../desktop/finder/README.md#저장-공간-정리) and [Windows tray](../desktop/windows/README.md#저장-공간-정리) guides in Korean.

In the browser, use **System & apps → App rules** to choose targets and a minimum age. Expand a rule to review its paths. **Add app folder rule** supports apps using an Electron cache layout. Enter a single folder name to match generated web, code and graphics cache files. Optionally remember these rules on this device or export and import a Fileply JSON profile.

Close the app first and pick its folder or a parent cache folder if your browser permits access. The web tool cannot detect running apps. Apps and the OS may clear holding folders under temporary or cache directories, so keep an independent backup. **Activity** shows aggregate counts and sizes for up to 50 actions while this tool is open. Export the log as CSV if needed.

### My folder

1. Open **Scan rules** to pick categories, a minimum age (30 days by default) and a size threshold (100 MB by default). **Choose folder** scans that folder and its descendants on your device. A scan leaves the files in place.
2. Review sizes, paths and reasons. **Select caches & temp** includes every page matching the current search and category. Select logs, incomplete downloads, installers, duplicates and large files individually. **CSV** exports the current list.
3. **Move to holding folder** copies each selected file into **Fileply 보관함** within the chosen folder, verifies the contents and then removes the original. Allow extra room for the copy. Held files still occupy disk space. File dates and permissions can change. Avoid editing files in another app during the move.
4. Reopen the same folder and choose **Holding folder → Restore to original location**. Existing files are skipped. **Delete permanently** requires selecting files moved and verified in this page session and typing **DELETE**. This bypasses the trash. After a reload you can still restore held files.

Duplicate detection compares same-size ordinary files byte for byte and shows which file will be retained. Comparisons are limited to 128 MiB per file and 1 GiB of reads overall. Scans cover up to 20,000 entries and 24 subfolder levels. System folders, startup locations, executables, credentials and some development directories are skipped.

**Choose files** and read-only mode leave the originals in place. **ZIP kept files** exports unselected scanned files with their relative paths. Keep a separate backup of the whole folder. The ZIP omits protected, skipped and unscanned files and empty folders.

## Settings and folders

Use **Save settings** in a tool and open it again from **Favorites → My tasks** on Home. Select compatible files first or add them in the tool. Only the preset name and supported settings are saved in your browser. Avoid sensitive names. Select the preset and use the trash icon to delete it.

In tools with tabs, your files and settings stay when you switch to another tab.

After a reload in a tool with presets, reselect your sources to reuse compatible options or choose **Start with defaults**. Temporary tab settings exclude files, names, passwords, text, page ranges and results.

Export a named preset as JSON and import it in the same tool. Check the preset name before sharing. Use **Batch rename** in Work files or results to preview substitutions, prefixes, suffixes and sequence numbers.

In **Combine tasks**, use the arrows to set task order, then save a preset. In **Batch converter**, add a sample for each file type and select the outputs. Browsers with directory access can apply those choices to a folder. Watch mode checks top-level files every 30 seconds for new names or changes in size or modification time as you switch tools in the same tab. Inactive tabs may pause. Stop from the banner or reload or close the tab.

Choose **Install extra tools** in the footer to install or remove PDF, Hangul/Word, OCR and RAW tools for offline use. JPG, PNG and WebP conversion, resizing and compression are set up automatically. To recognize scans while exporting PPTX or Excel offline, install both PDF and OCR. Use **Install app** when offered or add the site to your home screen. AI models, protected PDFs and some fonts may need a connection. The offline cache excludes user files.

## Meet an attachment limit

Search for **PDF under 5 MB**, **photo 500 KB** or **merge two files**. Fileply fills in the size for review before you run. Choose one combined PDF or a limit per file. A partial match shows the exact number of selected files it will use. Matching uses local rules and does not read file contents.

In [Compress PDF](https://fileply.kr/?lang=en#/compress), choose **By size** to set a per-file limit in MB. For 500 KB enter 0.5. The app tries up to three photo quality levels from the original, keeping text intact. If none fits, it shows the smallest result and the exact excess.

Select several PDFs, photos, Hangul documents or slides and choose **One PDF · 5 MB target**, or select **One PDF** in [Combine tasks](https://fileply.kr/?lang=en#/workflow). Adjust the order and limit, then compare the combined PDF before and after compression. Slides become images. Enable **Keep searchable Hangul text** to include a text layer for Hangul inputs. Open **Pages by source** and select a page range to compare its first page before and after compression. You can open OCR with pages without detectable text preselected. Review the range for photos and blank pages. OCR checks its PDF against the same size limit when started from this report. If it goes over, choose **Use same limit** to open compression. Text detection does not guarantee accuracy or layout fidelity.

Attachment limits use decimal KB and MB. Large video exports ask before processing. Above 64 MiB, video editing and MP4/WebM conversion prefer temporary storage. If it cannot be opened, you can opt into memory processing at the risk of tab closure. Device transfers allow video up to 512 MB with both devices' consent above 128 MiB. Other files remain capped at 128 MiB.

## Batch conversion and ZIP files

Drop HWP, HWPX, PDFs and images together and choose [Batch converter](https://fileply.kr/?lang=en#/batch-convert). Choose a format per file or set a common target first. With the per-file limit blank, PDFs and photos already in the chosen format stay unchanged. Leave page ranges blank for all pages.

Each file runs separately. Stop after the active file, retry just the failed items or download completed outputs as a ZIP. Save results before leaving the page. HWP ↔ HWPX converts the whole document and may change formatting. Hangul pages become images in PDF. Text extraction requires selectable text.

Use **Replace file** to fix a failed batch entry in place. PDF and image compression, image resizing and conversion, and Hangul batch export let you download completed results first and retry just the failed inputs. Changing all settings starts a new run.

**Size limits** in batch conversion lets you set separate MB limits per output and per ZIP. Over-budget JPGs and photos inside PDFs may be recompressed, including same-format outputs. Other formats are checked only. On multi-file results use **Check & split ZIP** to measure real ZIPs and download independent parts in order. Oversized single entries are identified for separate saving. Renaming a result invalidates the prepared archives.

[Extract or repack](https://fileply.kr/?lang=en#/archive-open) Open unencrypted, single-volume ZIP, 7Z, RAR and TAR files. Download files separately or preserve folders by repacking as ZIP, 7Z or TAR.

Standard ZIP, 7Z and TAR creation accepts up to 1,000 files and 96 MB of input.

In browsers with a save picker, **Create archive → ZIP to disk** reads 1 MiB at a time and stores up to 10,000 entries. Choose **Compress while writing** on supported browsers to use streaming DEFLATE. For multi-file results leave the ZIP limit blank and choose **Save to disk**. Use a new destination name.

## Hangul and Word documents

Open only HWP or HWPX files on the home screen to see every task and format on one page. Press PDF, Word, HWP or HWPX, JPG, PNG, TXT or HTML to convert and save right away. **Show more** adds PPT, EPUB, MD, WEBP, TIFF, BMP and AVIF. Several files are converted one by one and saved in one ZIP. If a file cannot be opened, the page names it with the reason and saves the rest.

**Pages and quality** sets the page range, the resolution and searchable text for PDFs. With searchable text on, the result says whether every page can be searched. TXT, HTML, MD and EPUB keep text and tables but leave out images. With a page range, Word does the same. HWP, HWPX and EPUB always convert the whole document. Results stay in **Work files**. Choose **Use this file** to continue with the file just made.

[Edit HWP & HWPX](https://fileply.kr/?lang=en#/hwp-edit) opens a Hangul document or a blank page so you can change text, formatting and tables without Hangul installed. The first visit downloads about 10 MB and needs a connection. The PC apps open it in your browser.

Press <kbd>Ctrl</kbd> + <kbd>S</kbd> or choose **Save as HWP** or **Save as HWPX** to download a copy. The original stays unchanged. There is no autosave, so save before closing. Saved copies stay in your work files for other tools, such as HWP to PDF.

The editor is in beta. Missing fonts are replaced with similar ones, which can move line breaks. Check the layout in Hangul before submitting a document. Password-protected documents cannot be saved.

[Manage HWP & HWPX](https://fileply.kr/?lang=en#/hwp-manage) compresses embedded photos, replaces phrases across documents, extracts images or collects tables into one Excel workbook. Merge documents in the order shown or save pages as editable HWPX copies. Check pagination after HWP conversion. Keep pages with spanning objects together. Complex structures may prevent a safe export.

For a per-file limit, choose **By size**. Enter 0.5 MB for 500 KB. Fileply keeps files already within the target and shows the excess if a document is still too large after compression.

[HWP mail merge](https://fileply.kr/?lang=en#/hwp-mailmerge) accepts a Hangul template and an XLSX, XLS or CSV roster. Choose **Try an example** to load a practice certificate with two sample records. Put `{{Name}}` in a paragraph or table and **Name** in the first row of the sheet. Review each record and set the file name pattern, such as `{{ID}}_{{Name}}`. Hidden rows and columns are skipped. Export individual HWPX or PDF copies or a combined PDF. Only share individual copies with their recipients.

### Convert a PDF right away

Open only PDF files on the home screen to see the common tasks and formats on one page. Press Word, HWPX, Excel, PPT, JPG, PNG or TXT to convert and save right away. **Show more** adds EPUB, WEBP, TIFF, BMP and AVIF. Several files are converted one by one and saved in one ZIP. Set the page range and the resolution under **Pages and quality**.

Word files keep text, tables and pictures in their places, along with form entries and check marks. Fonts become Malgun Gothic and columns become one. The layout can change, so check the result.

For HWPX, a page with a pattern, picture or typed value that could not be carried over is added as an image, and the other pages stay editable. The result names such pages. If a PDF was cropped, every format gets only the text that shows on the page. In HWPX, a page is added as an image if its edge cuts a picture or if the hidden letters cannot be taken out on their own.

For a scan without text, press **Read text and convert**. The same goes for a scan whose only text is a page number or the name of the scanner app. Pages scanned sideways or upside down are turned upright first. Language data is downloaded on first use and recognition runs on your device. Compare the text and numbers with the original. A protected file offers **Enter password** and a damaged one **Repair PDF** in the same place.

### PDF cleanup, splitting and text edits

Review blank and duplicate candidates in [Organize PDF pages](https://fileply.kr/?lang=en#/organize). [Split PDF](https://fileply.kr/?lang=en#/split) can start a file at an ID, a name, a title or a custom label. Confirm page boundaries and filenames, particularly where no text matches. Scans may require OCR. [Edit PDF text](https://fileply.kr/?lang=en#/pdf-text-edit) can replace or delete selected text on supported pages. Replacement fonts, reading order, forms and signatures may differ. Scans and complex layouts may be read-only.

In [Edit PDF](https://fileply.kr/?lang=en#/edit), open a document, start with a blank A4 page or try the sample worksheet.

- Use **Edit text** (E) to select and change outlined text. Review the replacement font and spacing. Use **Add text** (T) for new text.
- **Edit scan** runs OCR on the current page. Language files download on first use. Recognition runs on your device. Click a line on the page or in the list to replace or delete it. In a ruled table, each cell has its own lines. Check low-confidence lines in orange. Turn a sideways or upside-down page with [Rotate pages](https://fileply.kr/?lang=en#/rotate-pages) first. Pages corrected with OCR are saved with an image background and searchable text. Review complex backgrounds in the copy.
- Fill existing text fields and checkboxes highlighted in blue. Widgets with the same name share a value. Read-only, password and XFA fields are excluded.
- Choose **Find fields** to review printed rectangles, underlines and checkboxes. Click a numbered suggestion to exclude it. Check names and types before choosing **Add fields**. Run **Edit scan** first to suggest field names from nearby text. Select **Try scanned form** to practice.
- Use **Select** (V) to drag around objects or Shift-click them. Align or space them in **Properties**. Hold Alt/Option while dragging to pause snapping. **Layers** lets you lock or hide objects you added. Hidden objects are omitted from the saved copy.
- Match existing and new field names to the column headings in your roster. **Create from roster** previews filenames and field values for up to 50 records from Excel, CSV or JSON.
- In **Measure** (M), use **Scale** to mark a known length in millimetres on each page. Use **Save CSV** for distances and areas. Measurements are excluded from the PDF.

Press **Ctrl+S** (Mac **⌘S**) and download the copy or continue editing. The original stays unchanged. Existing digital signatures may become invalid in the copy.

In [Hangul preview](https://fileply.kr/?lang=en#/hwp-to-pdf), open **Check layout** and select a page number to review tables, possible merged cells, footnotes, shapes, orientation changes and items crossing a page edge. A table spanning pages can resemble merged cells. Compare with the original for font substitution and clipping.

Choose **Add searchable text to PDF** in Hangul preview or Hangul batch conversion to place the document's own text invisibly over the same spot on the page image. You can also opt in when merging in file order or using One PDF with HWP or HWPX inputs. After saving, Fileply says whether every page can be searched and names pages that are only pictures. Select **OCR image-only pages**, or **Text recognition** on the home screen, to process those pages. Text hidden behind shapes or pictures is left out. Check recognition and copy order, especially for tables. Keep this option off for redacted documents.

Only nearby pages keep small preview bitmaps. The export resolution is independent. In Hangul preview, **Stop task** during PDF or PNG conversion returns to your settings after the current step. The [24-page test](../tests/hwp-memory.cjs) covers scrolling, stopping, retry and cleanup in Chrome at an emulated 390px width. Memory and downloads on physical phones can differ.

[Six synthetic samples](../tests/hwp-samples.js) cover HWP and HWPX. The [Chrome test](../tests/hwp-quality.cjs) builds a separate reference PDF from fixed coordinates and checks page counts, dimensions and ink near both ends of each label. It does not certify full fidelity to Hancom Office.

[Hangul to Word](https://fileply.kr/?lang=en#/hwp-batch) preserves basic text and paragraph styles, tables and supported pictures in whole-document exports. [Word to Hangul](https://fileply.kr/?lang=en#/word-batch) retains editable text, emphasis and basic tables. Local pictures are embedded in paragraphs and table cells. Unsupported pictures become descriptions.

[Images to document](https://fileply.kr/?lang=en#/image-to-hwpx) puts one photo on each page when you choose the HWPX format. Optional headings use photo numbers or file names and remain editable as text.

[Fill an HWP template](https://fileply.kr/?lang=en#/hwp-copies) makes a separate HWPX file for each line. Enter the exact placeholder, such as `{{name}}`, then one name per line. Check the formatting before sharing.

## Scans and tables

With skipping enabled, [PDF OCR](https://fileply.kr/?lang=en#/ocr) checks for pages containing over 20 non-space characters before loading the engine. Scans whose only text is a page number or the name of the scanner app are still read. So are pages scanned sideways or upside down, which keep their look. If every page qualifies, the engine is not loaded. PDF and image OCR read ruled tables cell by cell, also in photos taken at an angle. Tabs separate the cells in the TXT, so you can paste a table into Excel. On small screens and touch devices OCR handles one page at a time at up to 10 megapixels. For PDF or image OCR, **Stop task** returns to your settings after the current step. Partial results are discarded.

[PDF to Excel](https://fileply.kr/?lang=en#/pdf-to-xlsx) detects merges in separate ruled tables and stacks them in reading order. Enable scan recognition for image-only pages. Tilted, sideways and upside-down scans are turned upright first, and tables in photos taken at an angle are laid flat. PDF to Word does the same. Very faint lines can reduce accuracy. Turn detection off to compare the text-spacing approach. CSV cannot store merges.

**PDF to Excel** recognizes year-first dates, currency amounts and percentages while keeping codes such as 001 as text. Disable automatic typing to preserve text. Borders and alignment apply to tables up to 30,000 cells.

[PDF to PowerPoint](https://fileply.kr/?lang=en#/pdf-to-pptx) separates supported text, including rotated lines, into editable boxes. **Separate pictures, shapes and tables** lifts pictures, solid rectangles and ruled tables with rectangular cell merges and flat fills onto the slide. Overlapping graphics can move together as a single visible image. Compare table styles and alignment before sharing. Optional scan recognition reads high-confidence words on plain light backgrounds. Shapes and uncertain regions remain in the image. Check font substitution on the destination computer.

### Replace a source

If a source cannot be opened in Merge or Combine tasks, use **Replace file** to swap it in place. Review the order and settings, then run again. **Stop task** returns to your settings at the next processing checkpoint. No partial PDF is saved.

## Images and graphics

### Convert a photo right away

Open only photos on the home screen to see every format and the photo tasks on one page. Press one of 22 formats, such as JPG, PNG, WEBP, PDF, HWPX, GIF, TIFF, BMP, PPT, ICO, AVIF or PSD, to convert and save right away. iPhone photos (HEIC) and camera RAW files work as well.

For PDF, HWPX and PPT, several photos go into one file, one on each page. For other formats each photo is converted on its own and saved in one ZIP. If a photo cannot be opened, the page names it with the reason and saves the rest. To set the order or the paper size, choose **Make one PDF**.

Under **Quality**, **High** gives a better picture in a larger file. JPG, PPM, PBM, PCX and HDR have no transparency, so clear areas become white.

### Scan paper documents

In [Scan documents](https://fileply.kr/?lang=en#/image-scan), choose photos or press **Use the camera** to take one page after another. Fileply finds the four corners, straightens the page and clears shadows. Drag a handle if a corner is off. Combine the pages in one PDF or save them as JPG. Photos stay on the device.

### Enhance and create

[Photo report](https://fileply.kr/?lang=en#/photo-report) places 1, 2, 4, 6 or 8 photos per page. Sort by capture time, add captions and export editable HWPX and PDF.

The **Keep the subject** tab of [Remove background](https://fileply.kr/?lang=en#/ai-cutout) isolates a subject on a transparent background. The **AI enhance** tab of [Adjust photos](https://fileply.kr/?lang=en#/ai-enhance) enlarges small images 3×. Check details against the original before saving a PNG. The output limit is 16 MP and 8,192 pixels per side. On first use the browser downloads the model and runtime. Photos stay on the device.

[Develop RAW](https://fileply.kr/?lang=en#/image-adjust) with exposure and white balance controls. Export 8-bit JPG, PNG or WebP, or save the current development as a 16-bit RGB TIFF before applying color filters. Full size is limited to 100 MB and 60 MP. Half size accepts up to 200 MB and 160 MP on supported hardware. If RAW decoding fails, you can opt into an embedded JPEG when available.

[Photo metadata](https://fileply.kr/?lang=en#/image-exif) can shift JPEG capture times by minutes or assign one timestamp. This retains GPS and device details. Choose **Remove** to strip metadata.

- [Image formats](https://fileply.kr/?lang=en#/image-convert) In addition to JPEG, PNG and WebP, save TIFF, BMP, AVIF, GIF, ICO, PSD, JXL, JP2, TGA, QOI, PPM, PBM, DDS, PCX, EXR and HDR. Use GIF or WebP to preserve animation. For PSD use the layer tool below.
- [Layers and animation](https://fileply.kr/?lang=en#/psd-layers) Export PSD to ORA or PNG bundles. Image conversion preserves frames between GIF and WebP.
- [Application photos](https://fileply.kr/?lang=en#/photo-form) Choose a Korean passport, driving licence, Q-Net, KHPLEI, Korean History or KCCI profile. Review face, background and exam rules at the linked official site. Density tags describe print size and cannot add detail. Enter the size limit from the application notice when the field is editable. Manual photo and signature modes remain available. Choose **ID photo sheets** on a profile result in the same tab to keep your crop. Confirm the suggested print size against your requirements. Leaving the crop and size unchanged embeds the exact JPEG in the print PDF.
- [Collage and social grid](https://fileply.kr/?lang=en#/collage) Arrange photos and video or use the social tool for carousels and 3×3 grids.

## Review before sharing

[Review before sharing](https://fileply.kr/?lang=en#/share-check) checks filenames for number and email patterns. It checks location and camera metadata in JPEG, PNG and WebP files up to 64 MB. Review faces and visible text yourself.

Choose **Check page text** to find pages with possible phone numbers, other number patterns or email addresses. For PDFs up to 64 MB, Fileply also checks for attachments, forms, annotations and links. Inspect scans and attachment contents separately.

Before you upload a scan or give it to an AI, open [Redact PDF](https://fileply.kr/?lang=en#/redact), draw a box over the names on one page and choose **Repeat on other pages**. The same cells are found even if each page has different rows or went in upside down or a little askew. Pages that are uncertain are marked **To check**. Names in running text, headers and footers need boxes of their own.

**Use neutral name** changes the filename only. Removing photo metadata re-encodes the photo as a still image. Removing PDF metadata can leave text, attachments and annotation authors in place. Changes can invalidate digital signatures.

[Device sharing](https://fileply.kr/?lang=en#/device-link) Exchange codes directly on the same network to send files and text. Optional controls act only on the receiver player. Only exchange codes with people you trust. Sharing content that depicts nudity is prohibited. [Privacy details](https://fileply.kr/about/#privacy)

## Video and audio

- [Video editor](https://fileply.kr/?lang=en#/video-edit) Choose bitrate and frame rate, mask areas, add captions and split clips.
- [Video and audio](https://fileply.kr/?lang=en#/media-convert) Use FFmpeg to convert short clips to MP4, WebM or GIF and save audio as MP3, M4A, WAV, FLAC or OGG. Large MP4 and WebM exports use streamed browser storage and device codecs. The engine downloads about 31 MB on first use.
- [Subtitles](https://fileply.kr/?lang=en#/subtitles) Download Whisper Tiny (about 44 MB) on first use and transcribe on device to SRT or WebVTT.
- [Audio studio](https://fileply.kr/?lang=en#/audio-edit) Trim sound and video, adjust EQ, reduce noise and remove silences. Stereo center reduction depends on the mix.
- [Screen recorder](https://fileply.kr/?lang=en#/screen-record) Preview before recording. Camera, tab audio and microphone are optional.
- [Media player](https://fileply.kr/?lang=en#/media-player) Playlist, tone controls, PiP, snapshots and browser-supported remote playback.

## Drawings and other files

[3D & CAD](https://fileply.kr/?lang=en#/tools/cad) lists the model and drawing tools. [Browse conversion formats](https://fileply.kr/?lang=en#/tools/other) under Other tools. Engines load on demand. See [dependencies and tests](../CONVERTERS.md).

- [3D models](https://fileply.kr/?lang=en#/model-convert) Convert STEP, IGES, BREP, STL, OBJ, PLY, GLB or 3MF to STL, OBJ, PLY, GLB or 3MF. Only the triangulated surface is kept. Check scale before printing.
- [DXF drawings](https://fileply.kr/?lang=en#/drawing-convert) Export linework from text DXF to SVG, PNG or PDF. Dimensions, labels and other entities can be omitted.
- [DWG drawings](https://fileply.kr/?lang=en#/dwg-convert) Convert DWG to DXF with the [LibreDWG web engine](https://github.com/mlightcad/libredwg-web). SVG, PNG and PDF show linework only. Check annotations and external references against the original.
- [DXF to DWG](https://fileply.kr/?lang=en#/drawing-convert) Produce R2000 drawings using [GNU LibreDWG 0.15, source and license](../vendor/dxf2dwg/README.md).
- [Export PowerPoint](https://fileply.kr/?lang=en#/slides-export) Choose slides from PPT, PPTX or PPSX for an image PDF, PNG or JPG. Check fonts and positions in legacy files.
- [Image resolution](https://fileply.kr/?lang=en#/pdf-dpi) Report the effective DPI of standard PDF images or rasterize pages.
- [Fonts](https://fileply.kr/?lang=en#/font-convert) Repackage TTF or OTF as WOFF or WOFF2, or recover the native format. Glyph outlines stay in their original format.
- [Create an EPUB](https://fileply.kr/?lang=en#/ebook-create) Use Hangul, PDF, DOCX and TXT files as chapters in a text-based EPUB. Each file name becomes a chapter title. Tables are kept from Hangul and PDF files.
- [Extract EPUB text](https://fileply.kr/?lang=en#/ebook-export) Export unencrypted EPUB chapters in reading order as DOCX, Markdown, HTML or TXT. Images and styles are omitted.
- [More ebook formats](https://fileply.kr/?lang=en#/ebook-export) Read unencrypted MOBI 6, FB2 and EPUB text, then export FB2, EPUB or Word.
- [Picture books](https://fileply.kr/?lang=en#/comic-book) Export CBZ and EPUB pictures in file name order.
- [Ask a PDF](https://fileply.kr/?lang=en#/pdf-ask) Quote passages with page numbers. The optional AI search downloads about 135 MB of language data on first use. Multilingual E5 compares up to 96 keyword matches.
- [Android packages](https://fileply.kr/?lang=en#/android-package) Inspect APK and AAB size. Build a temporary test APK with the [local helper](../scripts/universal_apk.py), Python 3, JDK 17 and [bundletool 1.18.3](https://github.com/google/bundletool/releases/tag/1.18.3).
- [Speed test](https://fileply.kr/?lang=en#/network-check) Contacts Cloudflare with synthetic data only on explicit start.
- [Local notes](https://fileply.kr/?lang=en#/notebook) Saved notes and attachments stay in this browser. Export before clearing site data.
- [Compare](https://fileply.kr/?lang=en#/file-diff) View text, document and sheet differences by line and image differences by pixel. Scanned pages whose letters are pictures are listed as not compared. Choose **Read text and compare** to recognize them first, or **Compare page appearance** to view both PDFs.
- [Blogger](https://fileply.kr/?lang=en#/blog-theme) Export XML and a sample page with five original layouts and four palettes.
