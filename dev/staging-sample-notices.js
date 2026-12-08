// STAGING ONLY (temporary). Seeds a few clearly-labelled sample panel notices so the look and the easing can be judged on the staging sites without a live save. It exists only on the `staging` branch, in
// a commit marked STAGING ONLY that is never merged to main; it does nothing off the staging hosts.
(function () {
  if (!/^(?:house|senate)-floor-staging\.evanhollander\.org$/.test(location.hostname) || !window.PanelNotices) return;
  const senate = /^senate/i.test(location.hostname) || /\/senate/.test(location.pathname);
  const sample = senate
    ? { 'senate-floor-schedule': 'Sample notice (staging only): this is how a line under a panel heading looks.', nominations: 'Sample notice (staging only): a second one, to see two panels at once.' }
    : { bills: 'Sample notice (staging only): this is how a line under a panel heading looks.', pipeline: 'Sample notice (staging only): a second one, to see two panels at once.' };
  window.PanelNotices.state.sample = sample;
})();
