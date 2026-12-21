// Observe both ends of the write. An older in-flight POST can contain the same
// value (notably after Undo), but must never satisfy this action's assertion.
async function afterSave(page, matches, action) {
  const writes = new WeakSet();
  const track = (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/api/project')) writes.add(request);
  };
  page.on('request', track);
  try {
    const [response] = await Promise.all([
      page.waitForResponse((response) => {
        const request = response.request();
        return writes.has(request) && response.ok() && matches(request.postDataJSON());
      }, { timeout: 10_000 }),
      Promise.resolve().then(action),
    ]);
    if (!(await response.json()).ok) throw new Error('The editor rejected the matching project save');
  } finally {
    page.off('request', track);
  }
}

module.exports = { afterSave };
