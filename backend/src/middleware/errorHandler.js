export function errorHandler(err, req, res, _next) {
  const status = err.status || (err.name === 'ZodError' ? 400 : 500);
  const message =
    err.name === 'ZodError'
      ? `Validation error: ${err.issues?.map((i) => `${i.path.join('.')}: ${i.message}`).join(', ')}`
      : status >= 500
        ? 'Internal server error'
        : err.message;

  // Structured log without exposing passwords, tokens, or note contents
  console.error(
    JSON.stringify({
      level: 'error',
      timestamp: new Date().toISOString(),
      method: req.method,
      path: req.path,
      status,
      message: err.message
    })
  );

  res.status(status).json({ error: message });
}
