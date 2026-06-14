// Shared skill definitions used by both the side panel and the service worker.
// Exposed on the global scope so it works in a module-less page script and via
// importScripts() inside the background service worker.
(() => {
  const BUILTIN_SKILLS = [
    {
      category: 'Comprehension',
      items: [
        { id: 'break-down', label: 'Break it down', prompt: 'Break down the foundational concepts on this page step-by-step, using examples to build understanding.' },
        { id: 'explain-simply', label: 'Explain simply', prompt: 'Simplify the complex text on this page using analogies suited for a kindergarten level.' },
        { id: 'explain-slang', label: 'Explain slang or jargon', prompt: 'Decode any informal terms, slang, or jargon on this page. Explain their origins, advise on usage, and suggest alternatives.' },
      ]
    },
    {
      category: 'Analysis',
      items: [
        { id: 'quotes', label: 'Quotes', prompt: 'Highlight notable statements from this page and explain why each one matters.' },
        { id: 'action-items', label: 'Action items', prompt: 'Scan this page for tasks and generate a list of actions, owners, and status.' },
        { id: 'opposing-view', label: 'Opposing view', prompt: 'Note the valid points of the argument on this page and build a respectful counter-argument.' },
        { id: 'summarize-table', label: 'Summarize as Table', prompt: 'Extract recurring data from this page to create a clean and organized tabular format.' },
        { id: 'build-timeline', label: 'Build timeline', prompt: 'Identify dates on this page and build a chronological sequence of events.' },
        { id: 'reading-level', label: 'Check reading level', prompt: 'Estimate the grade level of the content on this page to help determine the intended audience.' },
        { id: 'whats-in-this', label: "What's in this?", prompt: 'Create an infographic-style breakdown for the recipe or product described on this page.' },
      ]
    },
    {
      category: 'Writing',
      items: [
        { id: 'exec-summary', label: 'Executive summary', prompt: 'Condense this page by front-loading results and cutting content for a scannable overview.' },
        { id: 'rewrite-friendly', label: 'Rewrite friendly', prompt: 'Rewrite the text on this page with a friendly tone. Soften language with transitions and turn commands into polite requests.' },
        { id: 'shorten-text', label: 'Shorten text', prompt: 'Cut the word count of this page by half, removing filler and redundancy while keeping the meaning.' },
        { id: 'correct-grammar', label: 'Correct grammar', prompt: 'Fix grammar, spelling, and punctuation on this page while keeping the original tone and voice.' },
        { id: 'suggest-replies', label: 'Suggest replies', prompt: 'Analyze the tone of this page and offer three replies: a quick note, a full answer, and a diplomatic response.' },
      ]
    }
  ];

  const scope = typeof self !== 'undefined' ? self : globalThis;
  scope.FAIRY_BUILTIN_SKILLS = BUILTIN_SKILLS;
})();
