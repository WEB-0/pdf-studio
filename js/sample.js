import { newPdf, savePdf } from './core/pdf.js';

// Original practice sheets. No file requests or access to a user's documents.
export async function sampleFiles() {
  return Promise.all(['Orbits', 'Notes'].map(async (name, index) => {
    const doc = await newPdf();
    const { rgb, StandardFonts } = window.PDFLib;
    const serif = await doc.embedFont(StandardFonts.TimesRomanBold);
    const page = doc.addPage([595, 842]);
    const ink = rgb(.13, .24, .21), rust = rgb(.69, .24, .14);
    const text = (str, y, size = 15, style = {}) =>
      page.drawText(str, { x: 50, y, size, color: ink, ...style });
    const line = y => page.drawLine({ start: { x: 50, y }, end: { x: 545, y }, thickness: .65, color: ink });
    text('SCIENCE     /     FIELD NOTES                                       0' + (index + 1), 784, 12);
    line(767);
    text(index ? 'Observation log' : 'A world in orbit', 698, 42, { font: serif });
    if (!index) {
      text('Draw an arrow to label the Sun, Earth and Moon.', 648);
      const circle = (x, size, color) => page.drawCircle({ x, y: 404, size, color, borderColor: ink, borderWidth: 1 });
      circle(278, 150);
      circle(428, 52);
      circle(278, 55, rgb(.98, .68, .25));
      circle(428, 21, ink);
      circle(480, 7, rust);
      text('What does each object orbit?', 160, 19, { font: serif });
      line(112);
      line(68);
    } else {
      text('Choose a clear evening to observe the Moon.', 648);
      ['Date and time', 'Sketch the shape you see', 'What changed since your last observation?'].forEach((label, i) => {
        text(label, 563 - i * 170, 20, { font: serif });
        for (let j = 1; j <= 3; j++) line(563 - i * 170 - 40 * j);
      });
    }
    return new File([await savePdf(doc)], name + '.pdf', { type: 'application/pdf' });
  }));
}
