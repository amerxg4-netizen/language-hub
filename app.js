const languages = {
    japanese: { file: 'data.json',    key: 'romaji',   label: 'Japanese', code: 'ja' },
    italian:  { file: 'italian.json', key: 'italian',  label: 'Italian',  code: 'it' },
    spanish:  { file: 'spanish.json', key: 'spanish',  label: 'Spanish',  code: 'es' },
    german:   { file: 'german.json',  key: 'german',   label: 'German',   code: 'de' },
    french:   { file: 'french.json',  key: 'french',   label: 'French',   code: 'fr' },
    russian:  { file: 'russian.json', key: 'russian',  label: 'Russian',  code: 'ru' },
    chinese:  { file: 'chinese.json', key: 'pinyin',   label: 'Chinese',  code: 'zh' },
    kanji:    { file: 'kanji.json',   key: 'kanji',    label: 'Kanji',    code: 'ka' },
    persian:  { file: 'persian.json', key: 'persian',  label: 'Persian',  code: 'fa' }
};

let currentConfig = null;
let database = {};
const selectedDeckIds = new Set();
let quizQueue = [];
let mistakes = [];
let currentCard = null;
let score = 0;
let totalQuestions = 0;
let currentMode = 'normal';

// On-screen accent lists mapped to language code
const languageAccents = {
    es: ['á', 'é', 'í', 'ó', 'ú', 'ñ', 'ü'],
    de: ['ä', 'ö', 'ü', 'ß'],
    fr: ['é', 'è', 'à', 'ù', 'ç', 'â', 'ê', 'î', 'ô', 'û', 'ë', 'ï'],
    it: ['à', 'è', 'é', 'ì', 'ò', 'ù'],
    ru: ['ё']
};

// Sections mapping
let currentSection = 'vocabulary';
const sectionCategories = {
    vocabulary: ['verbs', 'nouns', 'adjectives'],
    simple_sentences: ['simple_sentences'],
    negative_sentences: ['negative_sentences'],
    wh_questions: ['wh_questions']
};

const categoryLabels = {
    verbs: 'Verbs',
    nouns: 'Nouns',
    adjectives: 'Adjectives',
    simple_sentences: 'Simple Sentences',
    negative_sentences: 'Negative Sentences',
    wh_questions: 'WH Questions'
};

// Voice management
let availableVoices = [];
let selectedVoiceIndex = -1; // -1 means auto-select
let isMuted = localStorage.getItem('polyglot-muted') === 'true';

// Theme Control Logic
function setTheme(themeName) {
    document.documentElement.setAttribute('data-theme', themeName);
    localStorage.setItem('polyglot-theme', themeName);
    
    const selector = document.getElementById('theme-select');
    if (selector) {
        selector.value = themeName;
    }
}

// Global Audio Mute Logic
function toggleMute() {
    isMuted = !isMuted;
    localStorage.setItem('polyglot-muted', isMuted);
    updateMuteButton();
}

function updateMuteButton() {
    const btn = document.getElementById('mute-toggle');
    if (btn) {
        btn.innerText = isMuted ? '🔇' : '🔊';
    }
}

// Normalized character formatting logic to prevent spelling penalty typos
function normalizeString(str) {
    if (!str) return '';
    return str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

// Daily Streak Tracker Functions
function updateStreak() {
    const today = new Date().toDateString();
    const lastDate = localStorage.getItem('polyglot-last-date');
    let streak = parseInt(localStorage.getItem('polyglot-streak') || '0');
    
    if (lastDate === today) {
        return;
    }
    
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = yesterday.toDateString();
    
    if (lastDate === yesterdayStr) {
        streak++;
    } else {
        streak = 1;
    }
    
    localStorage.setItem('polyglot-last-date', today);
    localStorage.setItem('polyglot-streak', streak.toString());
    displayStreak();
}

function displayStreak() {
    const streak = localStorage.getItem('polyglot-streak') || '0';
    const els = document.querySelectorAll('.streak-display');
    els.forEach(el => {
        el.innerHTML = streak > '0' ? `🔥 Streak: ${streak} Days` : '';
    });
}

function loadVoices() {
    availableVoices = window.speechSynthesis.getVoices();
    if (availableVoices.length > 0) {
        document.getElementById('voice-debug').innerText = `Voices Ready (${availableVoices.length})`;
        populateVoiceSelector();
        debugVoices();
    } else {
        document.getElementById('voice-debug').innerText = 'No voices available';
    }
}

function debugVoices() {
    console.log("Available voices:");
    availableVoices.forEach(voice => {
        console.log(`- ${voice.name} (${voice.lang}) - ${voice.localService ? 'Local' : 'Remote'}`);
    });
}

function populateVoiceSelector() {
    const selector = document.getElementById('voice-select');
    selector.innerHTML = '<option value="-1">Auto-select voice</option>';
    
    availableVoices.forEach((voice, index) => {
        const option = document.createElement('option');
        option.value = index;
        option.textContent = `${voice.name} (${voice.lang})`;
        selector.appendChild(option);
    });
    
    selector.value = selectedVoiceIndex;
}

function selectVoice(index) {
    selectedVoiceIndex = parseInt(index);
    if (selectedVoiceIndex >= 0 && selectedVoiceIndex < availableVoices.length) {
        const voice = availableVoices[selectedVoiceIndex];
        updateDebug(`Selected: ${voice.name} (${voice.lang})`);
    } else {
        updateDebug('Auto-selecting voice');
    }
}

function speak(text) {
    if (!text || !currentConfig || isMuted) return;
    
    window.speechSynthesis.cancel();
    
    if (availableVoices.length === 0) {
        availableVoices = window.speechSynthesis.getVoices();
        if (availableVoices.length === 0) {
            setTimeout(() => speak(text), 200);
            return;
        }
    }

    const utterance = new SpeechSynthesisUtterance(text);
    const targetLang = currentConfig.code;
    
    if (selectedVoiceIndex >= 0 && selectedVoiceIndex < availableVoices.length) {
        utterance.voice = availableVoices[selectedVoiceIndex];
        utterance.lang = availableVoices[selectedVoiceIndex].lang;
        updateDebug(`✓ Using selected: ${utterance.voice.name}`);
    } else {
        let bestVoice = null;
        
        // Strategy 1: Exact language match
        bestVoice = availableVoices.find(v => 
            v.lang.toLowerCase() === targetLang.toLowerCase() ||
            v.lang.toLowerCase().startsWith(targetLang.toLowerCase() + '-')
        );
        
        // Strategy 2: Language family match
        if (!bestVoice) {
            bestVoice = availableVoices.find(v => 
                v.lang.toLowerCase().startsWith(targetLang.toLowerCase())
            );
        }
        
        // Strategy 3: Dynamic fallback
        if (!bestVoice) {
            bestVoice = availableVoices.find(v => {
                try {
                    utterance.voice = v;
                    utterance.lang = targetLang;
                    return true;
                } catch (e) {
                    return false;
                }
            });
        }

        if (bestVoice) {
            utterance.voice = bestVoice;
            utterance.lang = bestVoice.lang;
            updateDebug(`✓ ${currentConfig.label}: ${bestVoice.name}`);
        } else {
            utterance.lang = targetLang;
            updateDebug(`⚠ No ${currentConfig.label} voice found - using default`);
        }
    }

    utterance.onerror = (event) => {
        console.error('Speech synthesis error:', event);
        updateDebug(`❌ Speech error: ${event.error}`);
    };
    
    utterance.onend = () => {
        updateDebug(`Target: ${currentConfig.label}`);
    };

    setTimeout(() => {
        window.speechSynthesis.speak(utterance);
    }, 50);
}

function updateDebug(msg) {
    document.getElementById('voice-debug').innerText = msg;
}

// Hub View -> Sections View
async function selectLanguage(langId) {
    currentConfig = languages[langId];
    document.getElementById('sections-title').innerText = `${currentConfig.label} Sections`;
    
    document.getElementById('hub-view').classList.add('hidden');
    document.getElementById('sections-view').classList.remove('hidden');
    
    toggleSectionButtons(true);
    const statusEl = document.getElementById('sections-loading-msg');
    statusEl.classList.remove('hidden');
    statusEl.innerText = "Loading data...";
    
    try {
        await loadData(currentConfig.file);
        toggleSectionButtons(false);
        statusEl.classList.add('hidden');
    } catch (err) {
        statusEl.innerText = "Error loading database file.";
    }
    updateDebug(`Target: ${currentConfig.label} (${currentConfig.code})`);
}

function toggleSectionButtons(disabled) {
    const cards = document.querySelectorAll('#sections-view .lang-card');
    cards.forEach(card => {
        if (disabled) {
            card.style.opacity = '0.5';
            card.style.pointerEvents = 'none';
        } else {
            card.style.opacity = '1';
            card.style.pointerEvents = 'auto';
        }
    });
}

// Sections View -> Decks Selection View
function selectSection(sectionId) {
    currentSection = sectionId;
    document.getElementById('app-title').innerText = `${currentConfig.label} - ${categoryLabels[sectionId] || 'Practice'}`;
    document.getElementById('label-normal').innerText = `${currentConfig.label} → Eng`;
    document.getElementById('label-reverse').innerText = `Eng → ${currentConfig.label}`;
    
    document.getElementById('sections-view').classList.add('hidden');
    document.getElementById('selection-view').classList.remove('hidden');
    document.getElementById('footer-bar').classList.remove('hidden');
    
    document.getElementById('loading-msg').classList.add('hidden');
    document.getElementById('content-area').classList.remove('hidden');
    renderDecks();
}

function goBackToSections() {
    document.getElementById('selection-view').classList.add('hidden');
    document.getElementById('footer-bar').classList.add('hidden');
    document.getElementById('sections-view').classList.remove('hidden');
    selectedDeckIds.clear();
    updateStartButton();
}

function goBackToHub() {
    document.getElementById('selection-view').classList.add('hidden');
    document.getElementById('sections-view').classList.add('hidden');
    document.getElementById('footer-bar').classList.add('hidden');
    document.getElementById('hub-view').classList.remove('hidden');
    database = {};
    selectedDeckIds.clear();
    updateStartButton();
    document.getElementById('content-area').classList.add('hidden');
    document.getElementById('loading-msg').classList.remove('hidden');
}

async function loadData(filename) {
    const response = await fetch(filename);
    if (!response.ok) throw new Error("File not found");
    database = await response.json();
}

function renderDecks() {
    const wrapper = document.getElementById('deck-wrapper');
    wrapper.innerHTML = '';
    
    const cats = sectionCategories[currentSection] || [];
    let categoriesFound = 0;

    cats.forEach(cat => {
        if (!database[cat] || database[cat].length === 0) return;
        categoriesFound++;

        const h2 = document.createElement('h2');
        const label = categoryLabels[cat] || (cat.charAt(0).toUpperCase() + cat.slice(1));
        h2.innerText = label;
        h2.style.borderBottom = "2px solid var(--border-color)"; 
        h2.style.color = "var(--text-color)";
        wrapper.appendChild(h2);

        const groupBtn = document.createElement('button');
        groupBtn.className = 'group-select-btn';
        groupBtn.innerText = `Select All ${label}`;
        groupBtn.onclick = () => toggleGroup(cat);
        wrapper.appendChild(groupBtn);

        const grid = document.createElement('div');
        grid.className = 'deck-grid'; 
        grid.id = `${cat}-grid`;

        database[cat].forEach(deck => {
            const uniqueId = `${cat}-${deck.deckId}`;
            const container = document.createElement('div');
            container.className = 'deck-item-container';
            container.id = `deck-${uniqueId}`;

            const selectArea = document.createElement('div');
            selectArea.className = 'deck-select-area';
            selectArea.innerText = deck.title;
            selectArea.onclick = () => toggleDeck(container, uniqueId);

            const studyBtn = document.createElement('div');
            studyBtn.className = 'deck-study-btn';
            studyBtn.innerHTML = '👁️';
            studyBtn.onclick = (e) => { e.stopPropagation(); openStudyView(deck); };

            container.appendChild(selectArea);
            container.appendChild(studyBtn);
            grid.appendChild(container);
        });
        wrapper.appendChild(grid);
    });

    if (categoriesFound === 0) {
        const noData = document.createElement('div');
        noData.style.textAlign = 'center';
        noData.style.color = 'var(--text-color)';
        noData.style.opacity = '0.6';
        noData.style.padding = '40px 20px';
        noData.innerText = 'No content available in this section yet.';
        wrapper.appendChild(noData);
    }
}

function toggleDeck(container, uniqueId) {
    if (selectedDeckIds.has(uniqueId)) { 
        selectedDeckIds.delete(uniqueId); 
        container.classList.remove('selected'); 
    } else { 
        selectedDeckIds.add(uniqueId); 
        container.classList.add('selected'); 
    }
    updateStartButton();
}

function toggleGroup(cat) {
    const grid = document.getElementById(`${cat}-grid`);
    const containers = grid.getElementsByClassName('deck-item-container');
    const allIds = database[cat].map(d => `${cat}-${d.deckId}`);
    const allSelected = allIds.every(id => selectedDeckIds.has(id));

    Array.from(containers).forEach((cont, index) => {
        const uId = `${cat}-${database[cat][index].deckId}`;
        if (allSelected) { 
            selectedDeckIds.delete(uId); 
            cont.classList.remove('selected'); 
        } else { 
            selectedDeckIds.add(uId); 
            cont.classList.add('selected'); 
        }
    });
    updateStartButton();
}

function updateStartButton() {
    const btn = document.getElementById('start-btn');
    const count = selectedDeckIds.size;
    btn.disabled = count === 0;
    btn.innerText = count === 0 ? "Select a Deck" : `Start Quiz (${count})`;
}

// --- STUDY VIEW (UPDATED TO 3D FLIP-CARDS) ---
function toggleStudyNative() {
    const checkbox = document.getElementById('study-native-toggle');
    const grid = document.getElementById('study-grid');
    if (checkbox.checked) grid.classList.remove('hide-native');
    else grid.classList.add('hide-native');
}

function openStudyView(deck) {
    document.getElementById('selection-view').classList.add('hidden');
    document.getElementById('footer-bar').classList.add('hidden');
    document.getElementById('study-view').classList.remove('hidden');
    document.getElementById('study-title').innerText = deck.title;
    const grid = document.getElementById('study-grid');
    grid.innerHTML = '';
    
    document.getElementById('study-native-toggle').checked = true;
    grid.classList.remove('hide-native');

    deck.words.forEach(word => {
        const card = document.createElement('div');
        card.className = 'study-card flip-card';
        const mainText = word[currentConfig.key];
        const nativeText = word.native ? `(${word.native})` : '';

        card.innerHTML = `
            <div class="flip-card-inner">
                <div class="flip-card-front">
                    <div class="study-word-row">
                        <span class="study-main">${mainText}</span>
                        <span class="study-native">${nativeText}</span>
                    </div>
                    <div class="audio-icon">🔊 Listen & Flip</div>
                </div>
                <div class="flip-card-back">
                    <div class="study-meaning">${word.meaning}</div>
                    <div class="flip-hint">Click to Flip Back</div>
                </div>
            </div>
        `;
        
        card.onclick = () => {
            card.classList.toggle('flipped');
            if (card.classList.contains('flipped')) {
                speak(word.native || mainText);
            }
        };
        grid.appendChild(card);
    });
}

function closeView(viewName) {
    document.getElementById(`${viewName}-view`).classList.add('hidden');
    document.getElementById('selection-view').classList.remove('hidden');
    document.getElementById('footer-bar').classList.remove('hidden');
    updateDebug(`Target: ${currentConfig.label}`);
}

// --- DICTIONARY ---
function openDictionary() {
    document.getElementById('selection-view').classList.add('hidden');
    document.getElementById('footer-bar').classList.add('hidden');
    document.getElementById('dictionary-view').classList.remove('hidden');
    populateDictionary();
}

function populateDictionary() {
    const list = document.getElementById('dict-list');
    list.innerHTML = '';
    const key = currentConfig.key;
    let allWords = [];
    
    const cats = sectionCategories[currentSection] || [];
    cats.forEach(cat => {
        if(database[cat]) {
            database[cat].forEach(deck => deck.words.forEach(w => allWords.push(w)));
        }
    });

    allWords.forEach(word => {
        const item = document.createElement('div');
        const native = word.native ? `<span style="color:${getComputedStyle(document.documentElement).getPropertyValue('--primary')}; margin-left:10px;">${word.native}</span>` : '';
        item.style = "background:var(--card-bg); padding:15px; border-radius:8px; border-left:5px solid var(--border-color); box-shadow:var(--shadow); display:flex; justify-content:space-between; align-items:center; color:var(--text-color);";
        item.innerHTML = `<div><span style="font-weight:bold; font-size:1.2rem;">${word[key]}</span>${native}</div><div style="color:var(--text-color); opacity: 0.7;">${word.meaning}</div>`;
        item.dataset.search = `${word[key].toLowerCase()} ${word.meaning.toLowerCase()} ${word.native ? word.native : ''}`;
        list.appendChild(item);
    });
}

function filterDictionary() {
    const query = document.getElementById('dict-search').value.toLowerCase();
    document.getElementById('dict-list').childNodes.forEach(item => {
        item.style.display = item.dataset.search.includes(query) ? 'flex' : 'none';
    });
}

// --- QUIZ VIEW ---
function toggleQuizNative() {
    const el = document.getElementById('quiz-native-text');
    const box = document.getElementById('quiz-native-toggle');
    if(box.checked) el.classList.remove('hidden-native');
    else el.classList.add('hidden-native');
}

// Shows character accent key buttons for applicable languages
function showAccentHelper() {
    const container = document.getElementById('accent-helper-container');
    container.innerHTML = '';
    
    const activeLangCode = currentConfig ? currentConfig.code : '';
    const accents = languageAccents[activeLangCode];
    
    if (currentMode === 'reverse' && accents && accents.length > 0) {
        container.classList.remove('hidden');
        accents.forEach(char => {
            const btn = document.createElement('button');
            btn.className = 'accent-btn';
            btn.type = 'button';
            btn.innerText = char;
            btn.onclick = () => {
                const input = document.getElementById('answer-input');
                input.value += char;
                input.focus();
            };
            container.appendChild(btn);
        });
    } else {
        container.classList.add('hidden');
    }
}

function startQuiz() {
    quizQueue = [];
    mistakes = [];
    const cats = sectionCategories[currentSection] || [];
    cats.forEach(cat => {
        if (database[cat]) {
            database[cat].forEach(deck => {
                if (selectedDeckIds.has(`${cat}-${deck.deckId}`)) quizQueue.push(...deck.words);
            });
        }
    });
    for (let i = quizQueue.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [quizQueue[i], quizQueue[j]] = [quizQueue[j], quizQueue[i]];
    }
    totalQuestions = quizQueue.length;
    score = 0;
    document.getElementById('selection-view').classList.add('hidden');
    document.getElementById('footer-bar').classList.add('hidden');
    document.getElementById('quiz-view').classList.remove('hidden');
    
    document.getElementById('quiz-native-toggle').checked = false;
    document.getElementById('quiz-native-text').classList.add('hidden-native');
    
    loadNextCard();
}

function loadNextCard() {
    const input = document.getElementById('answer-input');
    const question = document.getElementById('question-text');
    const nativeTextEl = document.getElementById('quiz-native-text');
    const hint = document.getElementById('hint-text');
    const toggle = document.getElementById('quiz-native-toggle');

    input.value = ''; 
    input.className = ''; 
    input.disabled = false; 
    question.classList.remove('shake'); 
    input.focus();
    
    const processed = totalQuestions - quizQueue.length - (currentCard ? 0 : 1);
    document.getElementById('progress-fill').style.width = `${(Math.max(0, processed) / totalQuestions) * 100}%`;

    if (quizQueue.length === 0) { finishQuiz(); return; }
    currentCard = quizQueue.pop();

    if (currentCard.native) {
        nativeTextEl.innerText = currentCard.native;
    } else {
        nativeTextEl.innerText = "";
    }
    
    if(toggle.checked) nativeTextEl.classList.remove('hidden-native');
    else nativeTextEl.classList.add('hidden-native');

    showAccentHelper();

    if (currentMode === 'normal') {
        question.innerText = currentCard[currentConfig.key];
        hint.innerText = "Type the meaning in English";
    } else {
        question.innerText = currentCard.meaning;
        hint.innerText = `Type the ${currentConfig.label}`;
    }
}

function checkAnswer() {
    const input = document.getElementById('answer-input');
    const userVal = input.value.trim().toLowerCase();
    const hint = document.getElementById('hint-text');
    if (!userVal) return;

    let isCorrect = false;
    let correctText = currentMode === 'normal' ? currentCard.meaning : currentCard[currentConfig.key];
    
    // Normalization parsing prevents spelling penalties due to minor diacritic accents/case gaps
    const cleanUserVal = normalizeString(userVal);

    if (currentMode === 'normal') {
        const acceptedMeanings = currentCard.meaning.split(',').map(m => normalizeString(m));
        isCorrect = acceptedMeanings.some(m => cleanUserVal === m || cleanUserVal.includes(m) || m.includes(cleanUserVal));
    } else {
        const cleanCorrectTarget = normalizeString(currentCard[currentConfig.key]);
        isCorrect = (cleanUserVal === cleanCorrectTarget);
    }

    if (isCorrect) {
        input.classList.add('correct'); 
        score++; 
        setTimeout(loadNextCard, 600);
    } else {
        mistakes.push(currentCard);
        input.classList.add('wrong');
        document.getElementById('question-text').classList.add('shake');
        const nativeHint = currentCard.native ? ` (${currentCard.native})` : '';
        hint.innerText = `Answer: ${correctText}${nativeHint}`;
        hint.style.color = "var(--error)";
        input.disabled = true;
        setTimeout(loadNextCard, 2000);
    }
}

// Controls animating circular scoreboard
function setProgressRing(percent) {
    const circle = document.querySelector('.progress-ring__circle');
    if (!circle) return;
    const radius = circle.r.baseVal.value;
    const circumference = radius * 2 * Math.PI;
    
    circle.style.strokeDasharray = `${circumference} ${circumference}`;
    const offset = circumference - (percent / 100) * circumference;
    circle.style.strokeDashoffset = offset;
}

function finishQuiz() {
    document.getElementById('quiz-view').classList.add('hidden');
    document.getElementById('result-view').classList.remove('hidden');
    document.getElementById('progress-fill').style.width = `100%`;
    document.getElementById('final-score').innerText = `Score: ${score} / ${totalQuestions}`;
    
    // Animate circular SVG indicator score
    const scorePercent = totalQuestions > 0 ? Math.round((score / totalQuestions) * 100) : 0;
    document.getElementById('final-percentage').innerText = `${scorePercent}%`;
    setProgressRing(scorePercent);

    // Update daily study habits streak counter
    updateStreak();

    // Trigger celebratory confetti canvas if perfect score is registered
    if (score === totalQuestions && typeof confetti === 'function') {
        confetti({
            particleCount: 100,
            spread: 70,
            origin: { y: 0.6 }
        });
    }
    
    const list = document.getElementById('mistakes-list');
    list.innerHTML = '';
    if (mistakes.length > 0) {
        document.getElementById('mistakes-section').classList.remove('hidden');
        mistakes.forEach(m => {
            const d = document.createElement('div');
            d.className = 'mistake-card';
            const native = m.native ? ` <span style='color:var(--text-color); opacity: 0.6;'>(${m.native})</span>` : '';
            d.innerHTML = `<span class="m-word">${m[currentConfig.key]}${native}</span><span>${m.meaning}</span>`;
            list.appendChild(d);
        });
    } else {
        document.getElementById('mistakes-section').classList.add('hidden');
    }
}

function quitQuiz() {
    document.getElementById('quiz-view').classList.add('hidden');
    document.getElementById('result-view').classList.add('hidden');
    document.getElementById('selection-view').classList.remove('hidden');
    document.getElementById('footer-bar').classList.remove('hidden');
    currentCard = null;
}

function updateMode(radio) { 
    currentMode = radio.value; 
}

// Global Event Listeners & Initializations
document.addEventListener('DOMContentLoaded', () => {
    // Apply preserved theme preference
    const savedTheme = localStorage.getItem('polyglot-theme') || 'light';
    setTheme(savedTheme);

    // Apply mute indicator preference
    updateMuteButton();

    // Display loaded streaks badge
    displayStreak();

    document.getElementById('answer-input').addEventListener('keydown', (e) => { 
        if (e.key === 'Enter') checkAnswer(); 
    });
    
    document.getElementById('voice-select').addEventListener('change', (e) => { 
        selectVoice(e.target.value); 
    });

    // Initialize speech synthesis
    loadVoices();
    if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = loadVoices;
    }
});

// --- OFFLINE PWA SERVICE WORKER REGISTRATION ---
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').then(reg => {
            console.log('ServiceWorker registered inside scope: ', reg.scope);
        }).catch(err => {
            console.log('ServiceWorker registration omitted: ', err);
        });
    });
}