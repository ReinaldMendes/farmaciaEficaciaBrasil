const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

let cloudinary = null;
const hasCloud = !!(process.env.CLOUDINARY_URL || (process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET));
if (hasCloud) {
  cloudinary = require('cloudinary').v2;
  if (!process.env.CLOUDINARY_URL) cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET, secure: true });
}
const LOCAL_DIR = path.join(__dirname, '..', 'uploads');
fs.mkdirSync(LOCAL_DIR, { recursive: true });

const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' };

// Salva um arquivo (buffer). Retorna { url, public_id }
async function saveFile(file, folder = 'produtos') {
  if (cloudinary) {
    return new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'eficacia/' + folder, resource_type: 'auto' },
        (err, r) => err ? reject(err) : resolve({ url: r.secure_url, public_id: r.public_id })
      );
      stream.end(file.buffer);
    });
  }
  const name = Date.now() + '-' + crypto.randomBytes(4).toString('hex') + (EXT[file.mimetype] || '.bin');
  fs.writeFileSync(path.join(LOCAL_DIR, name), file.buffer);
  return { url: '/uploads/' + name, public_id: 'local:' + name };
}

async function removeFile(public_id) {
  try {
    if (!public_id) return;
    if (public_id.startsWith('local:')) fs.unlink(path.join(LOCAL_DIR, public_id.slice(6)), () => {});
    else if (cloudinary) await cloudinary.uploader.destroy(public_id);
  } catch (e) { console.warn('removeFile', e.message); }
}

module.exports = { saveFile, removeFile, hasCloud, LOCAL_DIR };
