// A local illustration model: selecting a level cannot change project settings.
const autonomyModel = (() => {
  const modes = Object.freeze({
    'hands-on': {label:'Hands-on', description:'Every pull request waits for your approval.', review:'You review this pull request before it can merge.'},
    guarded: {label:'Guarded', description:'Automated review and checks. You step in on escalation.', review:'Automated review approves this change. Unresolved problems come back to you.'},
    autonomous: {label:'Autonomous', description:'The same checks and review. Human help for critical cases.', review:'Checks and automated review pass. Work continues; critical cases still need you.'},
  });
  function create() {
    let phase = 0;
    let mode = 'autonomous';
    let approved = false;
    let resolved = false;
    const needsApproval = () => mode === 'hands-on' && !approved;
    const needsResolution = () => mode === 'guarded' && !resolved;
    const canMerge = () => !needsApproval() && !needsResolution() && !(mode === 'guarded' && phase < 4);
    return {
      get phase() { return phase; },
      get mode() { return mode; },
      get awaitingApproval() { return phase === 4 && needsApproval(); },
      get awaitingResolution() { return phase === 4 && needsResolution(); },
      get issueResolved() { return resolved; },
      get canMerge() { return canMerge(); },
      select(value) {
        if (!Object.hasOwn(modes, value)) return false;
        mode = value;
        approved = false;
        resolved = false;
        phase = 4;
        return true;
      },
      seek(value) {
        if (!Number.isInteger(value) || value < 0 || value > 5) return false;
        if (value === 5 && !canMerge()) return false;
        if (value < 4) approved = false;
        if (value < 3) resolved = false;
        phase = value;
        return true;
      },
      advance() {
        if (phase === 4 && (needsApproval() || needsResolution())) return false;
        phase = (phase + 1) % 6;
        if (phase === 0) { approved = false; resolved = false; }
        return true;
      },
      resolve() {
        if (phase !== 4 || !needsResolution()) return false;
        resolved = true;
        // The example resumes at checks; resolving the setup is not approval.
        phase = 3;
        return true;
      },
      approve() {
        if (phase !== 4 || !needsApproval()) return false;
        approved = true;
        phase = 5;
        return true;
      },
    };
  }
  return {modes, create};
})();
if (typeof module !== 'undefined' && module.exports) module.exports = autonomyModel;
else window.AutopAutonomy = autonomyModel;
