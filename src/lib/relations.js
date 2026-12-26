const { HttpError } = require('./errors');

const fail = (message) => {
  throw new HttpError(422, message, 'relations');
};

/** Checks a complete set of relationships. Each item is { type, a, b } and a parent link means a is the parent of b. */
function checkRelations(memberIds, rels) {
  const members = new Set(memberIds);
  const parents = new Map();
  const seen = new Map();

  for (const { type, a, b } of rels) {
    if (!members.has(a) || !members.has(b)) fail('A relationship points to a member who is not on this tree.');
    if (a === b) fail('A member cannot be related to themselves.');
    const pair = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(pair)) fail('Two members can have only one direct relationship.');
    seen.set(pair, type);
    if (type === 'parent') parents.set(b, [...(parents.get(b) || []), a]);
  }

  for (const list of parents.values()) if (list.length > 2) fail('A member can have at most two parents.');

  const state = new Map();
  for (const start of members) {
    const stack = [[start, false]];
    while (stack.length) {
      const [id, leaving] = stack.pop();
      if (leaving) {
        state.set(id, 2);
        continue;
      }
      if (state.get(id) === 2) continue;
      if (state.get(id) === 1) continue;
      state.set(id, 1);
      stack.push([id, true]);
      for (const parent of parents.get(id) || []) {
        if (state.get(parent) === 1) fail('A member cannot be their own ancestor.');
        if (!state.get(parent)) stack.push([parent, false]);
      }
    }
  }
}

module.exports = { checkRelations };
