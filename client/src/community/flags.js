// THE COMMUNITY's own switch (Stage 6.0, owner 2026-12-20) — OFF. Kept INSIDE the community folder: switching the
// community on or off never touches the app's shared features.js, solo training or game mode. The UI preview turns it
// on through its own alias (vite.ui.config.js → harness/community/flagsPreview.js); the app's build keeps it off — and
// nothing in the app imports the community at all (it has its own preview entry: harness/community/index.html).
export const COMMUNITY_FLAGS = Object.freeze({
  COMMUNITY: false,        // 6.0 foundations (+ 6.2 friends / messages later)
  CO_TRAINING: false,      // 6.5 / 6.6
  SESSIONS: false,         // 6.4
  COMMUNITY_FORUM: false,  // 6.3
  MODERATION: false,       // 6.3 the moderator's screen (the server side has its own switch: COMMUNITY_MODERATION)
  VIRTUAL_PITCH: false,    // 6.7 / 6.8
  VR_PREVIEW: false,       // 6.9
});
export const communityOn = () => COMMUNITY_FLAGS.COMMUNITY === true;
