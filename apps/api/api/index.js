/**
 * Vercel Serverless Entry Point
 * Exports the Express app for Vercel to handle as a serverless function.
 */
const app = require('../index.js');

module.exports = app;
