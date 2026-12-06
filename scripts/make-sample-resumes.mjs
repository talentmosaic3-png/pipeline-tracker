// Generates a few fictional sample resumes (PDF + DOCX) plus invalid files for testing uploads.
// Usage: node scripts/make-sample-resumes.mjs <outputDir>
import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import JSZip from 'jszip';

const out = process.argv[2] || './sample-resumes';
fs.mkdirSync(out, { recursive: true });

const pdf = (file, lines) => new Promise((res) => {
  const doc = new PDFDocument(); const s = fs.createWriteStream(`${out}/${file}`); doc.pipe(s);
  lines.forEach((l, i) => doc.fontSize(i === 0 ? 20 : 11).text(l).moveDown(0.4)); doc.end(); s.on('finish', res);
});
await pdf('rohit_menon.pdf', ['Rohit Menon', 'rohit.menon@example.org | +91 98765 43210 | linkedin.com/in/rohit-menon-dev', 'Location: Bengaluru, India', 'Senior backend engineer with 8 years of experience building payment systems.', 'Experience', 'Razorpay - Staff Engineer (2021 - Present)', 'Flipkart - Senior Engineer (2018 - 2021)', 'Infosys - Engineer (2016 - 2018)', 'Education', 'B.Tech Computer Science, NIT Calicut, 2016']);

const zip = new JSZip();
zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
const paras = ['Meera Iyer', 'meera.iyer@example.org  |  +91 91234 56780', 'Location: Pune, Maharashtra', 'Product designer with 5 years of experience in B2B SaaS.', 'MBA, IIM Indore, 2019'].map((t) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`).join('');
zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paras}</w:body></w:document>`);
fs.writeFileSync(`${out}/meera_iyer.docx`, await zip.generateAsync({ type: 'nodebuffer' }));

fs.writeFileSync(`${out}/corrupt.pdf`, 'this is not really a pdf file, just text pretending to be one');
fs.writeFileSync(`${out}/notes.txt`, 'unsupported format');
console.log('Wrote sample files to', out);
