// Use the same line icons on shortcuts, catalog cards and individual tools.
import { icon } from './dom.js';

const aliases = {
  hwpx: 'badge:HWPX', word: 'badge:DOC', xlsx: 'badge:XLS', ppt: 'slides', jpg: 'badge:JPG',
  'image-compress': 'shrink', 'image-crop': 'crop', 'image-ocr': 'ocr', 'image-rotate': 'rotate',
  'image-to-pdf': 'image', 'image-watermark': 'droplet', 'qr-read': 'scan', 'remove-bg': 'eraser',
  'svg-edit': 'pen', invert: 'flip',
};

export function toolArt(name) {
  return icon(aliases[name] || name, 'tool-art');
}
