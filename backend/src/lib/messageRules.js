// ===== Edit messages: how long after sending a message its text can still be changed =====
// Keep in sync with frontend/src/constants (EDIT_WINDOW_MINUTES), which hides the Edit
// button after this; test/delete-edit.test.js fails if the two differ. A limit stops
// old conversations from being quietly rewritten.
export const EDIT_WINDOW_MINUTES = 15;

// ===== Chat search: longest search text the server accepts =====
// Keep in sync with frontend/src/constants (SEARCH_MAX_QUERY_LENGTH), the search box's
// maxLength; test/search.test.js fails if the two differ.
export const SEARCH_MAX_QUERY_LENGTH = 100;
