const fs = require('fs');
const path = require('path');

const root = __dirname;
const srcDir = path.join(root, 'img');
const distDir = path.join(root, 'dist', 'img');

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

if (fs.existsSync(srcDir)) {
  copyDir(srcDir, distDir);
  console.log('[copy_static] Copied', srcDir, '->', distDir);
} else {
  console.log('[copy_static] No img folder, nothing to copy');
}
