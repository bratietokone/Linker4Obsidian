'use strict';

// Model only the DOM class-list operations used by Linker's ribbon.
function createMockRibbon() {
  const classes = new Set();
  return {
    classList: {
      add(...names) { for (const name of names) classes.add(name); },
      contains(name) { return classes.has(name); },
      toggle(name, force = !classes.has(name)) {
        if (force) classes.add(name);
        else classes.delete(name);
        return classes.has(name);
      },
    },
  };
}

module.exports = { createMockRibbon };
