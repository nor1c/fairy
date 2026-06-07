const STORAGE_KEY = 'fairy_config';
const SKILLS_KEY = 'fairy_skills';

const $hostUrl = document.getElementById('host-url');
const $model = document.getElementById('model');
const $modelList = document.getElementById('model-list');
const $fetchModelsBtn = document.getElementById('fetch-models-btn');
const $apiKey = document.getElementById('api-key');
const $instruction = document.getElementById('instruction');
const $saveBtn = document.getElementById('save-btn');
const $testBtn = document.getElementById('test-btn');
const $status = document.getElementById('status');
const $testResult = document.getElementById('test-result');
const $testSteps = document.getElementById('test-steps');

// Skills elements
const $skillsList = document.getElementById('skills-list');
const $addSkillBtn = document.getElementById('add-skill-btn');
const $skillModalOverlay = document.getElementById('skill-modal-overlay');
const $skillModalTitle = document.getElementById('skill-modal-title');
const $skillLabel = document.getElementById('skill-label');
const $skillCategory = document.getElementById('skill-category');
const $skillPrompt = document.getElementById('skill-prompt');
const $skillCancelBtn = document.getElementById('skill-cancel-btn');
const $skillSaveBtn = document.getElementById('skill-save-btn');

let allModels = [];
let activeIndex = -1;
let editingSkillId = null;

const BUILT_IN_SKILLS = [
  {
    category: 'Comprehension',
    items: [
      { label: 'Break it down', prompt: 'Break down the foundational concepts on this page step-by-step, using examples to build understanding.' },
      { label: 'Explain simply', prompt: 'Simplify the complex text on this page using analogies suited for a kindergarten level.' },
      { label: 'Explain slang or jargon', prompt: 'Decode any informal terms, slang, or jargon on this page. Explain their origins, advise on usage, and suggest alternatives.' },
    ]
  },
  {
    category: 'Analysis',
    items: [
      { label: 'Quotes', prompt: 'Highlight notable statements from this page and explain why each one matters.' },
      { label: 'Action items', prompt: 'Scan this page for tasks and generate a list of actions, owners, and status.' },
      { label: 'Opposing view', prompt: 'Note the valid points of the argument on this page and build a respectful counter-argument.' },
      { label: 'Summarize as Table', prompt: 'Extract recurring data from this page to create a clean and organized tabular format.' },
      { label: 'Build timeline', prompt: 'Identify dates on this page and build a chronological sequence of events.' },
      { label: 'Check reading level', prompt: 'Estimate the grade level of the content on this page to help determine the intended audience.' },
      { label: "What's in this?", prompt: 'Create an infographic-style breakdown for the recipe or product described on this page.' },
    ]
  },
  {
    category: 'Writing',
    items: [
      { label: 'Executive summary', prompt: 'Condense this page by front-loading results and cutting content for a scannable overview.' },
      { label: 'Rewrite friendly', prompt: 'Rewrite the text on this page with a friendly tone. Soften language with transitions and turn commands into polite requests.' },
      { label: 'Shorten text', prompt: 'Cut the word count of this page by half, removing filler and redundancy while keeping the meaning.' },
      { label: 'Correct grammar', prompt: 'Fix grammar, spelling, and punctuation on this page while keeping the original tone and voice.' },
      { label: 'Suggest replies', prompt: 'Analyze the tone of this page and offer three replies: a quick note, a full answer, and a diplomatic response.' },
    ]
  }
];

// ── Load / Save ──

async function load() {
  const data = await chrome.storage.sync.get(STORAGE_KEY);
  const cfg = data[STORAGE_KEY] || {};
  $hostUrl.value = cfg.hostUrl || '';
  $model.value = cfg.model || '';
  $apiKey.value = cfg.apiKey || '';
  $instruction.value = cfg.instruction || '';
}

async function save() {
  const hostUrl = $hostUrl.value.trim().replace(/\/+$/, '');
  const model = $model.value.trim();
  const apiKey = $apiKey.value.trim();
  const instruction = $instruction.value.trim();

  if (!hostUrl) { setStatus('Host URL is required', '#c00'); return; }
  if (!model) { setStatus('Model is required', '#c00'); return; }

  await chrome.storage.sync.set({ [STORAGE_KEY]: { hostUrl, model, apiKey, instruction } });
  setStatus('Saved!', '#27ae60');
  setTimeout(() => setStatus(''), 2000);
}

function setStatus(text, color) {
  $status.textContent = text;
  $status.style.color = color || '#888';
}

// ── Model Dropdown ──

async function fetchModels() {
  const hostUrl = $hostUrl.value.trim().replace(/\/+$/, '');
  const apiKey = $apiKey.value.trim();
  if (!hostUrl) { setStatus('Enter Host URL first', '#c00'); return; }

  $fetchModelsBtn.disabled = true;
  $fetchModelsBtn.textContent = 'Loading...';

  try {
    const headers = {};
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
    const res = await fetch(`${hostUrl}/v1/models`, { headers, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    allModels = (body.data || []).map(m => ({ id: m.id, owner: m.owned_by || '' }));
    allModels.sort((a, b) => a.id.localeCompare(b.id));
    setStatus(`${allModels.length} models loaded`, '#27ae60');
    setTimeout(() => setStatus(''), 2000);
    renderDropdown($model.value.trim());
  } catch (err) {
    setStatus(`Failed: ${err.message}`, '#c00');
    allModels = [];
  } finally {
    $fetchModelsBtn.disabled = false;
    $fetchModelsBtn.textContent = 'Fetch models';
  }
}

function renderDropdown(filter) {
  $modelList.innerHTML = '';
  activeIndex = -1;

  if (!allModels.length) {
    $modelList.innerHTML = '<div class="dropdown-empty">No models loaded. Click "Fetch models".</div>';
    $modelList.classList.remove('hidden');
    return;
  }

  const q = (filter || '').toLowerCase();
  const filtered = q ? allModels.filter(m => m.id.toLowerCase().includes(q)) : allModels;

  if (!filtered.length) {
    $modelList.innerHTML = '<div class="dropdown-empty">No matches</div>';
    $modelList.classList.remove('hidden');
    return;
  }

  for (let i = 0; i < filtered.length; i++) {
    const div = document.createElement('div');
    div.className = 'dropdown-item';
    div.dataset.index = i;
    div.dataset.id = filtered[i].id;
    div.innerHTML = `${highlightMatch(filtered[i].id, q)}${filtered[i].owner ? `<span class="owner">${filtered[i].owner}</span>` : ''}`;
    div.addEventListener('mousedown', (e) => {
      e.preventDefault();
      $model.value = filtered[i].id;
      $modelList.classList.add('hidden');
    });
    $modelList.appendChild(div);
  }

  $modelList.classList.remove('hidden');
}

function highlightMatch(text, query) {
  if (!query) return text;
  const idx = text.toLowerCase().indexOf(query);
  if (idx === -1) return text;
  return text.slice(0, idx) + '<strong>' + text.slice(idx, idx + query.length) + '</strong>' + text.slice(idx + query.length);
}

$model.addEventListener('input', () => {
  if (allModels.length) renderDropdown($model.value.trim());
});

$model.addEventListener('focus', () => {
  if (allModels.length) renderDropdown($model.value.trim());
});

$model.addEventListener('blur', () => {
  setTimeout(() => $modelList.classList.add('hidden'), 150);
});

$model.addEventListener('keydown', (e) => {
  const items = $modelList.querySelectorAll('.dropdown-item');
  if (!items.length) return;

  if (e.key === 'ArrowDown') {
    e.preventDefault();
    activeIndex = Math.min(activeIndex + 1, items.length - 1);
    updateActive(items);
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    activeIndex = Math.max(activeIndex - 1, 0);
    updateActive(items);
  } else if (e.key === 'Enter' && activeIndex >= 0) {
    e.preventDefault();
    $model.value = items[activeIndex].dataset.id;
    $modelList.classList.add('hidden');
  } else if (e.key === 'Escape') {
    $modelList.classList.add('hidden');
  }
});

function updateActive(items) {
  items.forEach((el, i) => el.classList.toggle('active', i === activeIndex));
  if (activeIndex >= 0) items[activeIndex].scrollIntoView({ block: 'nearest' });
}

$fetchModelsBtn.addEventListener('click', fetchModels);

document.addEventListener('click', (e) => {
  if (!e.target.closest('.dropdown-wrap')) $modelList.classList.add('hidden');
});

// ── Test Connection ──

function makeStep(label) {
  const row = document.createElement('div');
  row.className = 'test-step';
  row.innerHTML = `<span class="step-icon">⏳</span><span class="step-label">${label}</span><span class="step-detail"></span>`;
  $testSteps.appendChild(row);
  return {
    pass(detail) {
      row.querySelector('.step-icon').textContent = '✅';
      if (detail) row.querySelector('.step-detail').textContent = detail;
    },
    fail(detail) {
      row.querySelector('.step-icon').textContent = '❌';
      if (detail) row.querySelector('.step-detail').textContent = detail;
    }
  };
}

async function testConnection() {
  const hostUrl = $hostUrl.value.trim().replace(/\/+$/, '');
  const model = $model.value.trim();
  const apiKey = $apiKey.value.trim();

  if (!hostUrl) { setStatus('Enter Host URL first', '#c00'); return; }
  if (!model) { setStatus('Enter Model first', '#c00'); return; }

  $testResult.classList.remove('hidden');
  $testSteps.innerHTML = '';
  $testBtn.disabled = true;

  const headers = { 'Content-Type': 'application/json' };
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  // Step 1: Host reachable (OpenAI-compatible /v1/models)
  const s1 = makeStep('Host reachable');
  let modelIds = [];
  try {
    const res = await fetch(`${hostUrl}/v1/models`, { headers, signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    modelIds = (body.data || []).map(m => m.id);
    s1.pass(`${modelIds.length} models`);
  } catch (err) {
    s1.fail(err.message);
    $testBtn.disabled = false;
    return;
  }

  // Step 2: Model exists
  const s2 = makeStep(`Model "${model}" available`);
  if (modelIds.includes(model)) {
    s2.pass('found');
  } else {
    s2.fail(`not found. Available: ${modelIds.slice(0, 5).join(', ')}${modelIds.length > 5 ? '...' : ''}`);
    $testBtn.disabled = false;
    return;
  }

  // Step 3: Chat completion
  const s3 = makeStep('Chat completion');
  try {
    const res = await fetch(`${hostUrl}/v1/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: 'user', content: 'Say "pong" and nothing else.' }],
        stream: false
      }),
      signal: AbortSignal.timeout(30000)
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`HTTP ${res.status}: ${errBody}`);
    }
    const body = await res.json();
    const reply = body.choices?.[0]?.message?.content?.trim();
    if (reply) {
      s3.pass(`"${reply.slice(0, 60)}${reply.length > 60 ? '...' : ''}"`);
    } else {
      s3.fail('empty response');
    }
  } catch (err) {
    s3.fail(err.message);
  }

  $testBtn.disabled = false;
}

$saveBtn.addEventListener('click', save);
$testBtn.addEventListener('click', testConnection);
load();

// ── Skills Management ──

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

async function loadCustomSkills() {
  const data = await chrome.storage.sync.get(SKILLS_KEY);
  return data[SKILLS_KEY] || [];
}

async function saveCustomSkills(skills) {
  await chrome.storage.sync.set({ [SKILLS_KEY]: skills });
}

function renderSkillsList() {
  $skillsList.innerHTML = '';

  // Built-in skills
  const builtInLabel = document.createElement('div');
  builtInLabel.className = 'section-label';
  builtInLabel.textContent = 'Built-in Skills';
  $skillsList.appendChild(builtInLabel);

  for (const cat of BUILT_IN_SKILLS) {
    for (const item of cat.items) {
      const card = createSkillCard({
        id: null,
        label: item.label,
        category: cat.category,
        prompt: item.prompt,
        builtIn: true
      });
      $skillsList.appendChild(card);
    }
  }

  // Custom skills
  loadCustomSkills().then(customSkills => {
    if (customSkills.length > 0) {
      const customLabel = document.createElement('div');
      customLabel.className = 'section-label';
      customLabel.textContent = 'Custom Skills';
      $skillsList.appendChild(customLabel);

      for (const skill of customSkills) {
        const card = createSkillCard({
          id: skill.id,
          label: skill.label,
          category: skill.category,
          prompt: skill.prompt,
          builtIn: false
        });
        $skillsList.appendChild(card);
      }
    }
  });
}

function createSkillCard({ id, label, category, prompt, builtIn }) {
  const card = document.createElement('div');
  card.className = 'skill-card';

  const header = document.createElement('div');
  header.className = 'skill-card-header';

  const title = document.createElement('span');
  title.className = 'skill-card-title';
  title.textContent = label;

  const catBadge = document.createElement('span');
  catBadge.className = 'skill-card-category';
  catBadge.textContent = category || 'General';

  header.appendChild(title);
  if (builtIn) {
    const builtInBadge = document.createElement('span');
    builtInBadge.className = 'built-in-badge';
    builtInBadge.textContent = 'Built-in';
    header.appendChild(builtInBadge);
  } else {
    header.appendChild(catBadge);
  }

  const promptEl = document.createElement('div');
  promptEl.className = 'skill-card-prompt';
  promptEl.textContent = prompt;

  card.appendChild(header);
  card.appendChild(promptEl);

  if (!builtIn) {
    const actions = document.createElement('div');
    actions.className = 'skill-card-actions';

    const editBtn = document.createElement('button');
    editBtn.className = 'btn-secondary';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => openEditSkillModal(id));

    const deleteBtn = document.createElement('button');
    deleteBtn.className = 'btn-danger';
    deleteBtn.textContent = 'Delete';
    deleteBtn.addEventListener('click', () => deleteSkill(id));

    actions.appendChild(editBtn);
    actions.appendChild(deleteBtn);
    card.appendChild(actions);
  }

  return card;
}

function openNewSkillModal() {
  editingSkillId = null;
  $skillModalTitle.textContent = 'New Skill';
  $skillLabel.value = '';
  $skillCategory.value = '';
  $skillPrompt.value = '';
  $skillModalOverlay.classList.add('visible');
  $skillLabel.focus();
}

async function openEditSkillModal(id) {
  const skills = await loadCustomSkills();
  const skill = skills.find(s => s.id === id);
  if (!skill) return;

  editingSkillId = id;
  $skillModalTitle.textContent = 'Edit Skill';
  $skillLabel.value = skill.label;
  $skillCategory.value = skill.category || '';
  $skillPrompt.value = skill.prompt;
  $skillModalOverlay.classList.add('visible');
  $skillLabel.focus();
}

function closeSkillModal() {
  $skillModalOverlay.classList.remove('visible');
  editingSkillId = null;
}

async function saveSkill() {
  const label = $skillLabel.value.trim();
  const category = $skillCategory.value.trim();
  const prompt = $skillPrompt.value.trim();

  if (!label) { setStatus('Skill name is required', '#c00'); return; }
  if (!prompt) { setStatus('Prompt is required', '#c00'); return; }

  const skills = await loadCustomSkills();

  if (editingSkillId) {
    const idx = skills.findIndex(s => s.id === editingSkillId);
    if (idx !== -1) {
      skills[idx] = { ...skills[idx], label, category, prompt };
    }
  } else {
    skills.push({ id: generateId(), label, category, prompt });
  }

  await saveCustomSkills(skills);
  closeSkillModal();
  renderSkillsList();
  setStatus('Skill saved!', '#27ae60');
  setTimeout(() => setStatus(''), 2000);
}

async function deleteSkill(id) {
  if (!confirm('Delete this skill?')) return;
  const skills = await loadCustomSkills();
  const filtered = skills.filter(s => s.id !== id);
  await saveCustomSkills(filtered);
  renderSkillsList();
  setStatus('Skill deleted', '#27ae60');
  setTimeout(() => setStatus(''), 2000);
}

$addSkillBtn.addEventListener('click', openNewSkillModal);
$skillCancelBtn.addEventListener('click', closeSkillModal);
$skillSaveBtn.addEventListener('click', saveSkill);
$skillModalOverlay.addEventListener('click', (e) => {
  if (e.target === $skillModalOverlay) closeSkillModal();
});

renderSkillsList();
