const jwt = require('jsonwebtoken');
const { supabaseAdmin } = require('@autopromo/shared/db');

const JWT_SECRET = process.env.JWT_SECRET;

/**
 * Verify JWT token from Authorization header.
 * Sets req.user with decoded token payload.
 */
function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authorization header required (Bearer token)' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ error: 'Token expired' });
    }
    return res.status(401).json({ error: 'Invalid token' });
  }
}

/**
 * Require the user to be the owner (admin).
 * Must be used after requireAuth.
 */
function requireOwner(req, res, next) {
  if (!req.user || req.user.role !== 'owner') {
    return res.status(403).json({ error: 'Owner access required' });
  }
  next();
}

/**
 * Require the user to be a specific client or the owner.
 * Checks req.params.id or req.body.client_id against req.user.client_id.
 */
function requireClientOrOwner(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  if (req.user.role === 'owner') return next();

  const requestedClientId = req.params.id || req.body.client_id || req.query.client_id;
  if (req.user.client_id && req.user.client_id === requestedClientId) {
    return next();
  }

  return res.status(403).json({ error: 'Access denied' });
}

/**
 * Verify Supabase Auth token (alternative auth method for portal).
 */
async function requireSupabaseAuth(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authorization header required' });
  }

  const token = authHeader.split(' ')[1];

  try {
    if (!supabaseAdmin) {
      return res.status(500).json({ error: 'Supabase admin client not configured' });
    }

    const { data: { user }, error } = await supabaseAdmin.auth.getUser(token);

    if (error || !user) {
      return res.status(401).json({ error: 'Invalid Supabase token' });
    }

    // Look up client by email
    const { data: client } = await supabaseAdmin
      .from('clients')
      .select('id, tier, status')
      .eq('email', user.email)
      .single();

    req.user = {
      id: user.id,
      email: user.email,
      client_id: client?.id,
      tier: client?.tier,
      role: user.email === process.env.OWNER_EMAIL ? 'owner' : 'client',
    };

    next();
  } catch (err) {
    return res.status(401).json({ error: 'Authentication failed' });
  }
}

/**
 * Generate a JWT token (used for internal API calls and testing).
 */
function generateToken(payload, expiresIn = '24h') {
  return jwt.sign(payload, JWT_SECRET, { expiresIn });
}

module.exports = {
  requireAuth,
  requireOwner,
  requireClientOrOwner,
  requireSupabaseAuth,
  generateToken,
};
