(() => {
  const toolbar = document.getElementById('read-aloud-toolbar');
  if (!toolbar) return;

  const status = toolbar.querySelector('[data-speech-status]');
  const speedSelect = toolbar.querySelector('[data-speech-speed]');
  const voiceSelect = toolbar.querySelector('[data-speech-voice]');
  const buttons = Object.fromEntries(
    [...toolbar.querySelectorAll('[data-speech-action]')].map((button) => [button.dataset.speechAction, button])
  );
  const supported = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;

  if (!supported) {
    Object.values(buttons).forEach((button) => { button.disabled = true; });
    speedSelect.disabled = true;
    voiceSelect.disabled = true;
    status.textContent = 'Read Aloud is unavailable in this browser. Use your screen reader or browser accessibility tools to read this page.';
    return;
  }

  const synthesis = window.speechSynthesis;
  let voices = [];
  let chunks = [];
  let chunkIndex = 0;
  let generation = 0;
  let playing = false;
  let paused = false;

  function syncControls() {
    // Keep Play available so it can restart the active page from the beginning.
    buttons.play.disabled = false;
    buttons.pause.disabled = !playing || paused;
    buttons.resume.disabled = !playing || !paused;
    buttons.stop.disabled = !playing;
  }

  function selectedView() {
    return document.querySelector('.page-view[data-page]:not([hidden])');
  }

  function chartDescription(svg) {
    const parts = [];
    const label = svg.getAttribute('aria-label');
    const labelIds = (svg.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    const name = label || labelIds.map((id) => svg.ownerDocument.getElementById(id)?.textContent.trim()).filter(Boolean).join(' ');
    if (name) parts.push(`Chart: ${name}.`);

    const descriptionIds = (svg.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
    const descriptions = descriptionIds.map((id) => svg.ownerDocument.getElementById(id)?.textContent.trim()).filter(Boolean);
    if (!descriptions.length) {
      const desc = svg.querySelector(':scope > desc');
      if (desc?.textContent.trim()) descriptions.push(desc.textContent.trim());
    }
    if (descriptions.length) parts.push(descriptions.join(' '));
    return parts.join(' ');
  }

  function pageSections() {
    const active = selectedView();
    if (!active) return [];
    const clone = active.cloneNode(true);
    const sourceNodes = [active, ...active.querySelectorAll('*')];
    const clonedNodes = [clone, ...clone.querySelectorAll('*')];
    sourceNodes.forEach((node, index) => {
      const style = window.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
        clonedNodes[index].remove();
      }
    });
    const sections = [];
    const seen = new Set();

    // Replace each meaningful SVG with its description in place so descriptions
    // stay in document order instead of being read before the page heading.
    clone.querySelectorAll('svg:not([aria-hidden="true"])').forEach((svg) => {
      const description = chartDescription(svg);
      if (description) {
        const paragraph = clone.ownerDocument.createElement('p');
        paragraph.textContent = description;
        svg.replaceWith(paragraph);
      } else {
        svg.remove();
      }
    });

    // Collapsed disclosures are hidden content. Keep only their visible summary.
    clone.querySelectorAll('details:not([open])').forEach((details) => {
      [...details.children].forEach((child) => {
        if (child.tagName !== 'SUMMARY') child.remove();
      });
    });

    clone.querySelectorAll([
      '[hidden]', '[inert]', '[aria-hidden="true"]', '[role="status"]', '[role="alert"]',
      '[data-resource-live]', '[role="tooltip"]',
      'nav', 'button:not(.resource-face-front)', 'select', 'input', 'textarea', 'output',
      'svg', 'script', 'style', '.read-aloud', '.q1-tooltip', '.q2-tooltip', '.q3-tooltip',
      '.q4-tooltip', '.q5-tooltip', '.resource-flip-cue', '.resource-controls',
      '.resource-keyboard-hint', '.back-link', '.resource-download', '[data-view-link]'
    ].join(',')).forEach((node) => node.remove());

    const blockSelector = [
      'h1', 'h2', 'h3', 'h4', 'p', 'li', 'summary', 'blockquote', 'figcaption', 'tr',
      '.resource-face-front', '.q3-selected-count', '.q3-trend-note', '.q3-axis-note'
    ].join(',');

    clone.querySelectorAll(blockSelector).forEach((node) => {
      // Avoid reading a list/table item twice when it contains another selected block.
      if (node.parentElement?.closest('.resource-face-front')) return;
      if (node.matches('li') && node.querySelector('li')) return;
      if (node.matches('tr') && node.querySelector('tr')) return;
      const text = node.textContent.replace(/\s+/g, ' ').trim();
      if (!text || seen.has(text)) return;
      sections.push(text);
      seen.add(text);
    });
    return sections;
  }

  function splitForSpeech(sections) {
    const maxLength = 650;
    const chunks = [];
    sections.forEach((section) => {
      const sentences = section.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [section];
      let current = '';
      sentences.forEach((sentence) => {
        let remaining = sentence.trim();
        while (remaining.length > maxLength) {
          const splitAt = remaining.lastIndexOf(' ', maxLength);
          const boundary = splitAt > 0 ? splitAt : maxLength;
          const part = remaining.slice(0, boundary).trim();
          if (part) chunks.push(part);
          remaining = remaining.slice(boundary).trim();
        }
        if (!remaining) return;
        if (current && current.length + remaining.length + 1 > maxLength) {
          chunks.push(current);
          current = remaining;
        } else {
          current = current ? `${current} ${remaining}` : remaining;
        }
      });
      if (current) chunks.push(current);
    });
    return chunks;
  }

  function selectedVoice() {
    const voiceURI = voiceSelect.value;
    return voices.find((voice) => voice.voiceURI === voiceURI) || null;
  }

  function speakNext(token) {
    if (token !== generation || !playing || paused) return;
    if (chunkIndex >= chunks.length) {
      playing = false;
      paused = false;
      chunks = [];
      status.textContent = 'Reading complete.';
      syncControls();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[chunkIndex]);
    const voice = selectedVoice();
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = document.documentElement.lang || 'en-AU';
    }
    utterance.rate = Number(speedSelect.value) || 1;
    utterance.onend = () => {
      if (token !== generation) return;
      chunkIndex += 1;
      speakNext(token);
    };
    utterance.onerror = (event) => {
      if (token !== generation || event.error === 'canceled' || event.error === 'interrupted') return;
      generation += 1;
      playing = false;
      paused = false;
      chunks = [];
      status.textContent = 'Speech could not continue. Press Play to try again.';
      syncControls();
    };

    try {
      synthesis.speak(utterance);
    } catch (error) {
      generation += 1;
      playing = false;
      paused = false;
      chunks = [];
      status.textContent = 'Speech could not start. Press Play to try again.';
      syncControls();
    }
  }

  function play() {
    generation += 1;
    synthesis.cancel();
    chunks = splitForSpeech(pageSections());
    chunkIndex = 0;
    paused = false;
    if (!chunks.length) {
      playing = false;
      status.textContent = 'No readable page content was found.';
      syncControls();
      return;
    }
    playing = true;
    status.textContent = 'Reading this page.';
    syncControls();
    speakNext(generation);
  }

  function stop(message = 'Reading stopped.') {
    generation += 1;
    synthesis.cancel();
    chunks = [];
    chunkIndex = 0;
    playing = false;
    paused = false;
    status.textContent = message;
    syncControls();
  }

  buttons.play.addEventListener('click', play);
  buttons.pause.addEventListener('click', () => {
    if (!playing || paused) return;
    synthesis.pause();
    paused = true;
    status.textContent = 'Reading paused.';
    syncControls();
  });
  buttons.resume.addEventListener('click', () => {
    if (!playing || !paused) return;
    synthesis.resume();
    paused = false;
    status.textContent = 'Reading this page.';
    syncControls();
  });
  buttons.stop.addEventListener('click', () => stop());

  function updateVoices() {
    const previous = voiceSelect.value;
    voices = synthesis.getVoices();
    voiceSelect.replaceChildren(new Option('System default', ''));
    voices.forEach((voice) => {
      const option = new Option(`${voice.name} (${voice.lang})${voice.default ? ' — default' : ''}`, voice.voiceURI);
      voiceSelect.add(option);
    });
    if (voices.some((voice) => voice.voiceURI === previous)) voiceSelect.value = previous;
    else {
      const australianEnglish = voices.find((voice) => /^en-AU$/i.test(voice.lang));
      if (australianEnglish) voiceSelect.value = australianEnglish.voiceURI;
    }
  }

  if ('onvoiceschanged' in synthesis) synthesis.onvoiceschanged = updateVoices;
  else synthesis.addEventListener?.('voiceschanged', updateVoices);
  updateVoices();

  window.addEventListener('app:viewchange', (event) => {
    const page = event.detail?.page || 'this page';
    stop(`Ready to read ${page === 'home' ? 'the home page' : `the ${page} page`}.`);
  });

  syncControls();
})();
