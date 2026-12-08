// node --import ./harness/ext-loader.mjs — the app's extensionless imports ('./pitch') resolve to './pitch.js' under
// plain Node (the offline harness scripts run the app's own engine code)
export async function resolve(spec, ctx, next) {
  try { return await next(spec, ctx); } catch (e) { if (spec.startsWith('.') && !/\.[cm]?js$/.test(spec)) return next(spec + '.js', ctx); throw e; }
}
