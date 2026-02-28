const { supabase, supabaseAdmin } = require('./db');
const constants = require('./constants');
const prompts = require('./prompts.json');

module.exports = {
  supabase,
  supabaseAdmin,
  prompts,
  ...constants,
};
