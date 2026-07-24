// server/src/middlewares/authMiddleware.js
const jwt = require('jsonwebtoken');

const getSecrets = () => [
  process.env.JWT_SECRET,
  'fallback-secret-for-dev',
  'secret'
].filter(Boolean);

const verifyToken = (token, options = {}) => {
  const secrets = getSecrets();
  let lastErr = null;
  for (const secret of secrets) {
    try {
      return jwt.verify(token, secret, options);
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Invalid or expired token');
};

const authMiddleware = (req, res, next) => {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.split(' ')[1] : authHeader;
  
  if (!token) {
    return res.status(401).json({ error: '请先登录' });
  }

  try {
    const decoded = verifyToken(token);
    req.userId = decoded.userId;
    req.userRole = decoded.role;
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'token无效' });
  }
};

module.exports = {
  authMiddleware,
  verifyToken,
  getSecrets
};
