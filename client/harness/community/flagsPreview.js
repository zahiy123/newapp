// THE UI PREVIEW ONLY (owner 2026-12-20): the community's 6.0 switch ON so its infrastructure can be seen at
// http://localhost:5290/harness/community/index.html — the app's own src/community/flags.js stays OFF.
export const COMMUNITY_FLAGS = Object.freeze({ COMMUNITY: true, CO_TRAINING: true, SESSIONS: true, COMMUNITY_FORUM: true, MODERATION: true, VIRTUAL_PITCH: false, VR_PREVIEW: false });
export const communityOn = () => COMMUNITY_FLAGS.COMMUNITY === true;
