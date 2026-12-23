// node standalone.mjs > ~/Downloads/meal-diary.html
import { readFileSync } from 'node:fs'

const read = (path, encoding = 'utf8') => readFileSync(new URL(path, import.meta.url), encoding)
const app = read('diary.js').replace(/\.\.\/\.\.\/miniprogram\/assets\/meal-\d+\.webp/g,
  path => 'data:image/webp;base64,' + read(path, 'base64'))
const html = read('index.html')
  .replace('<link rel="stylesheet" href="diary.css">', () => `<style>${read('diary.css')}</style>`)
  .replace('<script src="foods.js"></script>', () => `<script>${read('foods.js')}</script>`)
  .replace('<script src="diary.js"></script>', () => `<script>${app}</script>`)
process.stdout.write(html)
