// Render the repository-native SVG into the PNG consumed by Wails.
// Usage: node scripts/render-app-icon.cjs [absolute path to sharp]
const fs = require('node:fs')
const path = require('node:path')
const sharp = require(process.argv[2] || 'sharp')
const root = path.resolve(__dirname, '..')
fs.mkdirSync(path.join(root, 'build'), { recursive: true })
sharp(path.join(root, 'frontend/src/assets/app-icon.svg'))
  .resize(1024, 1024)
  .png()
  .toFile(path.join(root, 'build/appicon.png'))
  .then(() => process.stdout.write('Rendered build/appicon.png (1024 × 1024)\n'))
  .catch(error => { process.stderr.write(String(error) + '\n'); process.exitCode = 1 })
