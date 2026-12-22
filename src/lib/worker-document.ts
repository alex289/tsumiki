// The parser decodes HTML entities with a DOM element in browsers, which workers do not have.
// The worker only measures time, so any character will do.
Object.assign(globalThis, { document: { createElement: () => ({ textContent: 'x' }) } })
