export function notFound(req, res) {
  res
    .status(404)
    .json({ message: `Route not found: ${req.method} ${req.path}` })
}

// Express requires all four parameters to recognize an error handler.
export function errorHandler(error, _req, res, _next) {
  const status =
    Number.isInteger(error.status) && error.status >= 400 && error.status <= 599
      ? error.status
      : 500

  if (status >= 500) console.error(error)

  res.status(status).json({
    message: status >= 500 ? 'Internal server error' : error.message,
  })
}
