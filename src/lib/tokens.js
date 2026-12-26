const crypto = require('crypto');

const secret = () => crypto.randomBytes(32).toString('base64url');
const publicId = () => crypto.randomBytes(12).toString('hex');
const hash = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

module.exports = { secret, publicId, hash };
