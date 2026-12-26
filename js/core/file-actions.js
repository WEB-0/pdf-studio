import { ACCEPT, extOf, filterAccept } from './files.js';

export const documents = ['docx', 'xlsx', 'xls', 'csv', 'txt', 'md', 'markdown', 'html', 'htm'];
export const pickAccept = [ACCEPT.pdf, ACCEPT.image, '.hwp', '.hwpx', ...documents.map(ext => '.' + ext)].join(',');

// Accept File objects as well as named tool outputs. Never read file contents here.
export function kindOf(file) {
  const ext = extOf(file.name);
  if (ext === 'hwp' || ext === 'hwpx') return 'hangul';
  if (documents.includes(ext)) return 'document';
  if (filterAccept([file], ACCEPT.pdf).length) return 'pdf';
  if (filterAccept([file], ACCEPT.image).length) return 'image';
  return '';
}

// Each suggestion must take the entire selection. In particular, most PDF
// editors and the Office converter open only the first file they receive.
export function actionsFor(files) {
  const kinds = new Set(files.map(kindOf));
  const one = files.length === 1;
  if (!files.length || kinds.has('')) return [];
  if (kinds.has('document')) return one ? ['doc-to-pdf'] : [];
  if (kinds.size > 1) return kinds.has('hangul') ? ['merge'] : ['merge', 'organize'];
  if (kinds.has('hangul')) return one ? ['hwp-to-pdf', 'hwp-copies', 'hwp-batch', 'merge'] : ['hwp-batch', 'merge'];
  if (kinds.has('pdf')) return one
    ? ['edit', 'organize', 'merge', 'split', 'compress', 'pdf-to-hwpx', 'pdf-to-image', 'viewer', 'page-numbers', 'watermark', 'protect']
    : ['merge', 'organize', 'compress'];
  const actions = ['image-to-pdf', 'image-to-hwpx', 'image-compress', 'image-resize', 'image-crop', 'image-convert', 'image-mosaic', 'merge'];
  if (one && extOf(files[0].name) === 'svg') actions.unshift('svg-edit');
  return actions;
}
