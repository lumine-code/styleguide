// Styleguide examples are literal templates with LF line endings.
module.exports = function dedent([text]) {
  const lines = text.split("\n");
  let indentation = Infinity;
  for (const line of lines) {
    const prefix = /^[ \t]+(?=\S)/.exec(line)?.[0];
    if (prefix) indentation = Math.min(indentation, prefix.length);
  }
  return lines
    .map((line) => (/^[ \t]/.test(line) ? line.slice(indentation) : line))
    .join("\n")
    .trim();
};
