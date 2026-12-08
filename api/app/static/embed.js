(function() {
  'use strict';

  // Get minimum config from script tag
  const scriptTag = document.currentScript;
  const companySlug = scriptTag?.getAttribute('data-company-slug');
  const apiUrl = scriptTag?.getAttribute('data-api-url') || 'http://localhost:8000';

  if (!companySlug) {
    console.error('Multi-Agent RAG SaaS Widget: Missing data-company-slug attribute');
    return;
  }

  // Fallback values from data attributes
  const fallbackConfig = {
    position: scriptTag?.getAttribute('data-position') || 'bottom-right',
    primaryColor: scriptTag?.getAttribute('data-primary-color') || '#6366f1',
    theme: scriptTag?.getAttribute('data-theme') || 'dark',
    welcomeText: scriptTag?.getAttribute('data-welcome-text') || 'Hi there! How can we help you today?',
    subtitleText: scriptTag?.getAttribute('data-subtitle-text') || 'We typically reply instantly',
    headerColor: '',
    placeholderText: 'Type your message...',
    showHeaderSubtitle: true,
    hideBranding: false,
    autoOpenDelay: 0,
    buttonIcon: 'chat',
    chatTemplate: 'default',
    suggestedMessages: [],
  };

  // Fetch settings from backend, then initialize widget
  async function loadAndInit() {
    let config = { ...fallbackConfig };

    try {
      const res = await fetch(`${apiUrl}/public/chatbot/${companySlug}/embed-settings`);
      if (res.ok) {
        const data = await res.json();
        const s = data.settings;
        if (s) {
          config.theme = s.theme || config.theme;
          config.position = (s.position === 'left' ? 'bottom-left' : 'bottom-right');
          config.primaryColor = s.primaryColor || config.primaryColor;
          config.welcomeText = s.welcomeText ?? config.welcomeText;
          config.subtitleText = s.subtitleText ?? config.subtitleText;
          config.placeholderText = s.placeholderText || config.placeholderText;
          config.showHeaderSubtitle = s.showHeaderSubtitle ?? config.showHeaderSubtitle;
          config.hideBranding = s.hideBranding ?? config.hideBranding;
          config.autoOpenDelay = s.autoOpenDelay ?? config.autoOpenDelay;
          config.buttonIcon = s.buttonIcon || config.buttonIcon;
          config.headerColor = s.headerColor ?? config.headerColor;
          config.chatTemplate = s.chatTemplate || config.chatTemplate;
          config.suggestedMessages = Array.isArray(s.suggestedMessages) ? s.suggestedMessages.filter(Boolean) : config.suggestedMessages;
        }
      }
    } catch (e) {
      // Use fallback config
    }

    initWidget(config);
  }

  function initWidget(config) {
    const {
      position, primaryColor, headerColor, theme, welcomeText, subtitleText,
      placeholderText, showHeaderSubtitle, hideBranding, autoOpenDelay,
      buttonIcon, chatTemplate, suggestedMessages
    } = config;

    const resolvedHeaderColor = headerColor || primaryColor;

    // Widget State
    let isOpen = false;
    let chatId = null;
    let messages = [];
    let bookingState = null;
    let bookingReceipt = null;
    let isLoading = false;
    let companyInfo = null;

    // Theme colors
    const darkColors = {
      bg: '#09090b',
      bgInput: '#27272a',
      text: '#e4e4e7',
      textSecondary: '#a1a1aa',
      textMuted: '#71717a',
      border: '#27272a',
      scrollbar: '#3f3f46',
      focusRing: '#3f3f46',
    };

    const lightColors = {
      bg: '#ffffff',
      bgInput: '#f4f4f5',
      text: '#18181b',
      textSecondary: '#3f3f46',
      textMuted: '#71717a',
      border: '#e4e4e7',
      scrollbar: '#d4d4d8',
      focusRing: '#d4d4d8',
    };

    const colors = theme === 'light' ? lightColors : darkColors;

    // Button icon SVGs
    const buttonIcons = {
      chat: `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 21 1.9-5.7a8.5 8.5 0 1 1 3.8 3.8z"></path></svg>`,
      message: `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="16" x="2" y="4" rx="2"></rect><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"></path></svg>`,
      headset: `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"></path></svg>`,
      sparkle: `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"></path><path d="M5 3v4"></path><path d="M19 17v4"></path><path d="M3 5h4"></path><path d="M17 19h4"></path></svg>`,
      bolt: `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg>`,
      help: `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><path d="M12 17h.01"></path></svg>`,
      robot: `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 8V4H8"></path><rect width="16" height="12" x="4" y="8" rx="2"></rect><path d="M2 14h2"></path><path d="M20 14h2"></path><path d="M15 13v2"></path><path d="M9 13v2"></path></svg>`,
      wand: `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72Z"></path><path d="m14 7 3 3"></path><path d="M5 6v4"></path><path d="M19 14v4"></path><path d="M10 2v2"></path><path d="M7 8H3"></path><path d="M21 16h-4"></path><path d="M11 3H9"></path></svg>`,
      phone: `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"></path></svg>`,
      bubble: `<svg class="chat-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4c0-1.1.9-2 2-2h8a2 2 0 0 1 2 2v5Z"></path><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"></path></svg>`,
    };

    const selectedIcon = buttonIcons[buttonIcon] || buttonIcons.chat;
    const closeIcon = `<svg class="close-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;
    const sendIcon = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="22" y1="2" x2="11" y2="13"></line><polygon points="22 2 15 22 11 13 2 9 22 2"></polygon></svg>`;

    // Template-specific values
    const isBubbles = chatTemplate === 'bubbles';
    const isMinimal = chatTemplate === 'minimal';

    const modalRadius = isBubbles ? '24px' : isMinimal ? '8px' : '16px';
    // Header radius removed — modal overflow:hidden clips the corners
    const toggleRadius = isMinimal ? '12px' : '50%';
    const inputRadius = isBubbles ? '28px' : isMinimal ? '8px' : '24px';
    const modalShadow = isMinimal
      ? `0 8px 30px rgba(0, 0, 0, ${theme === 'light' ? '0.1' : '0.4'})`
      : `0 20px 50px rgba(0, 0, 0, ${theme === 'light' ? '0.15' : '0.5'})`;

    // Header styling per template
    const headerBg = isMinimal ? colors.bg : resolvedHeaderColor;
    const headerBorder = isMinimal ? `border-bottom: 1px solid ${colors.border};` : '';
    const headerTitleColor = isMinimal ? colors.text : '#ffffff';
    const headerSubtitleColor = isMinimal ? colors.textMuted : 'rgba(255, 255, 255, 0.7)';
    const headerPadding = isBubbles ? '20px 16px' : isMinimal ? '14px 16px' : '16px';
    const headerTitleSize = isMinimal ? '14px' : '16px';
    const headerTitleWeight = isMinimal ? '600' : isBubbles ? '600' : '500';
    const headerSubtitleSize = isMinimal ? '11px' : '12px';

    // Close button per template
    const closeBtnRadius = isBubbles ? '16px' : isMinimal ? '6px' : '8px';
    const closeBtnColor = isMinimal ? colors.textMuted : 'rgba(255, 255, 255, 0.7)';
    const closeBtnHoverBg = isMinimal ? (theme === 'light' ? '#f4f4f5' : '#27272a') : 'rgba(255, 255, 255, 0.15)';
    const closeBtnHoverColor = isMinimal ? colors.text : '#ffffff';
    const closeBtnSize = isMinimal ? '28px' : '32px';
    const closeBtnIconSize = isMinimal ? '16px' : '18px';

    // Bubbles template: close button has bg
    const closeBtnBg = isBubbles ? 'rgba(255,255,255,0.15)' : 'transparent';

    // Send button per template
    const sendBtnBg = isBubbles ? primaryColor : isMinimal ? primaryColor : 'transparent';
    const sendBtnDisabledBg = isBubbles ? colors.bgInput : isMinimal ? 'transparent' : 'transparent';
    const sendBtnColor = isBubbles ? '#ffffff' : isMinimal ? '#ffffff' : colors.textMuted;
    const sendBtnDisabledColor = isBubbles ? colors.textMuted : isMinimal ? colors.textMuted : colors.textMuted;
    const sendBtnSize = isBubbles ? '34px' : isMinimal ? '30px' : '32px';
    const sendBtnRadius = isMinimal ? '6px' : '50%';
    const sendBtnIconSize = isBubbles ? '16px' : isMinimal ? '14px' : '18px';

    // Input area styling
    const inputWrapperBg = isMinimal ? 'transparent' : colors.bgInput;
    const inputWrapperBorder = isMinimal ? `border: 1px solid ${colors.border};` : '';
    const inputPadding = isBubbles ? '8px 8px 8px 18px' : isMinimal ? '8px 8px 8px 12px' : '8px 8px 8px 16px';
    const inputAreaPad = isMinimal ? '12px 14px' : '16px';
    const inputFontSize = isMinimal ? '13px' : '14px';
    const msgAreaPad = isMinimal ? '12px 14px' : '8px 16px';

    // Message styles per template
    let userMsgStyles = '';
    let botMsgContentStyles = '';
    if (isBubbles) {
      userMsgStyles = `
        background: ${primaryColor};
        color: #ffffff;
        border-radius: 20px 20px 4px 20px;
        padding: 10px 16px;
        line-height: 1.5;
      `;
      botMsgContentStyles = `
        background: ${colors.bgInput};
        color: ${colors.text};
        border-radius: 20px 20px 20px 4px;
        padding: 10px 16px;
        line-height: 1.5;
      `;
    } else if (isMinimal) {
      userMsgStyles = `
        background: ${theme === 'light' ? '#f0f0f0' : '#1a1a1e'};
        color: ${colors.text};
        border-radius: 6px;
        padding: 8px 12px;
        font-size: 13px;
        line-height: 1.5;
      `;
      botMsgContentStyles = `
        color: ${colors.textSecondary};
        padding: 6px 0;
        font-size: 13px;
        line-height: 1.6;
      `;
    } else {
      userMsgStyles = `
        background: ${colors.bgInput};
        color: ${colors.text};
        border-radius: 18px;
        padding: 10px 14px;
      `;
      botMsgContentStyles = `
        color: ${colors.textSecondary};
        padding: 4px 0;
        line-height: 1.6;
      `;
    }

    const msgSpacing = isBubbles ? '10px' : isMinimal ? '6px' : '8px';

    // CSS Styles with theme + template support
    const styles = `
      .rag-widget-container * {
        box-sizing: border-box;
        font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
        margin: 0;
        padding: 0;
      }

      .rag-toggle-btn {
        position: fixed;
        ${position === 'bottom-left' ? 'left: 20px;' : 'right: 20px;'}
        bottom: 20px;
        width: 56px;
        height: 56px;
        border-radius: ${toggleRadius};
        background: ${primaryColor};
        border: none;
        cursor: pointer;
        box-shadow: 0 4px 20px rgba(0, 0, 0, ${theme === 'light' ? '0.15' : '0.4'});
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all 0.2s ease;
        z-index: 999998;
      }

      .rag-toggle-btn:hover {
        transform: scale(1.05);
      }

      .rag-toggle-btn svg {
        width: 24px;
        height: 24px;
        color: white;
        transition: opacity 0.3s ease, transform 0.4s cubic-bezier(0.4, 0, 0.2, 1);
      }

      .rag-toggle-btn svg.chat-icon {
        transform: scale(1) rotate(0deg);
      }

      .rag-toggle-btn.open svg.chat-icon {
        opacity: 0;
        transform: scale(0) rotate(90deg);
      }

      .rag-toggle-btn svg.close-icon {
        position: absolute;
        opacity: 0;
        transform: scale(0) rotate(-90deg);
      }

      .rag-toggle-btn.open svg.close-icon {
        opacity: 1;
        transform: scale(1) rotate(0deg);
      }

      .rag-modal {
        position: fixed;
        ${position === 'bottom-left' ? 'left: 20px;' : 'right: 20px;'}
        bottom: 88px;
        width: 420px;
        max-width: calc(100vw - 40px);
        height: 600px;
        max-height: calc(100vh - 120px);
        background: ${colors.bg};
        border-radius: ${modalRadius};
        ${isMinimal ? `border: 1px solid ${colors.border};` : ''}
        box-shadow: ${modalShadow};
        display: flex;
        flex-direction: column;
        overflow: hidden;
        z-index: 999999;
        transform: translateY(10px);
        opacity: 0;
        visibility: hidden;
        transition: all 0.2s ease;
      }

      .rag-modal.open {
        transform: translateY(0);
        opacity: 1;
        visibility: visible;
      }

      @media (max-width: 480px) {
        .rag-modal {
          max-width: calc(100vw - 40px);
          max-height: min(66dvh, calc(100dvh - 104px));
        }
      }

      .rag-modal.expanded {
        bottom: max(24px, env(safe-area-inset-bottom));
        width: 620px;
        height: 720px;
        max-height: calc(100dvh - 48px);
      }

      @media (max-width: 480px) {
        .rag-modal.expanded {
          max-height: min(78dvh, calc(100dvh - 48px));
        }
      }

      .rag-header-actions, .rag-booking-controls {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .rag-booking-controls {
        margin: 0 0 12px;
        max-height: 12rem;
        overflow-y: auto;
        flex-shrink: 0;
      }

      .rag-booking-controls button, .rag-booking-controls select, .rag-booking-start {
        font: inherit;
        font-size: 13px;
        border: 1px solid ${colors.border};
        border-radius: 8px;
        padding: 6px 10px;
        background: ${colors.bg};
        color: ${colors.text};
      }

      .rag-booking-controls select {
        appearance: none;
        -webkit-appearance: none;
        padding-right: 30px;
        background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%236b7280' stroke-width='2.5' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
        background-repeat: no-repeat;
        background-position: right 10px center;
      }

      .rag-booking-controls button, .rag-booking-start {
        cursor: pointer;
      }

      .rag-booking-controls .rag-booking-confirm {
        background: ${colors.bgInput};
        border-color: ${primaryColor};
        font-weight: 600;
      }

      .rag-booking-start {
        margin: 0 16px 8px;
        align-self: flex-start;
      }

      .rag-booking-start[hidden], .rag-booking-start:disabled { display: none; }

      .rag-header {
        padding: ${headerPadding};
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-shrink: 0;
        background: ${headerBg};
        ${headerBorder}
      }

      .rag-header-text {
        display: flex;
        align-items: center;
        gap: ${isBubbles ? '12px' : '0'};
      }

      .rag-header-text h3 {
        font-size: ${headerTitleSize};
        font-weight: ${headerTitleWeight};
        color: ${headerTitleColor};
      }

      .rag-header-text p {
        font-size: ${headerSubtitleSize};
        color: ${headerSubtitleColor};
        margin-top: ${isMinimal ? '1px' : '2px'};
      }

      .rag-close-btn {
        width: ${closeBtnSize};
        height: ${closeBtnSize};
        border-radius: ${closeBtnRadius};
        background: ${closeBtnBg};
        border: none;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        color: ${closeBtnColor};
        transition: all 0.15s;
      }

      .rag-close-btn:hover {
        background: ${closeBtnHoverBg};
        color: ${closeBtnHoverColor};
      }

      .rag-close-btn svg {
        width: ${closeBtnIconSize};
        height: ${closeBtnIconSize};
      }

      .rag-messages {
        flex: 1;
        overflow-y: auto;
        padding: ${msgAreaPad};
        display: flex;
        flex-direction: column;
      }

      .rag-messages::-webkit-scrollbar {
        width: 4px;
      }

      .rag-messages::-webkit-scrollbar-thumb {
        background: ${colors.scrollbar};
        border-radius: 4px;
      }

      .rag-message {
        max-width: 85%;
        margin-bottom: ${msgSpacing};
        animation: rag-fadeIn 0.2s ease;
      }

      @keyframes rag-fadeIn {
        from { opacity: 0; transform: translateY(4px); }
        to { opacity: 1; transform: translateY(0); }
      }

      .rag-message.user {
        align-self: flex-end;
      }

      .rag-message.bot-msg {
        display: flex;
        align-items: ${isBubbles ? 'flex-end' : 'flex-start'};
        gap: 8px;
      }

      .rag-message.user .rag-message-content {
        ${userMsgStyles}
      }

      .rag-message:not(.user) .rag-message-content {
        ${botMsgContentStyles}
      }

      .rag-message-content {
        font-size: 14px;
        word-break: break-word;
        line-height: 1.6;
      }

      .rag-message-content strong {
        font-weight: 600;
        color: ${colors.text};
      }

      .rag-message-content em {
        font-style: italic;
      }

      .rag-message-content .ce-list {
        margin: 4px 0;
        padding: 0 0 0 20px;
      }

      .rag-message-content .ce-list li {
        margin-bottom: 2px;
        line-height: 1.5;
      }

      .rag-message-content .ce-code-block {
        background: ${colors.bgInput};
        padding: 10px 12px;
        border-radius: 8px;
        overflow-x: auto;
        margin: 6px 0;
        font-size: 13px;
        line-height: 1.5;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        white-space: pre-wrap;
        word-break: break-word;
      }

      .rag-message-content .ce-inline-code {
        background: ${colors.bgInput};
        padding: 1px 5px;
        border-radius: 4px;
        font-size: 13px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      }

      .rag-message.user .rag-message-content {
        white-space: pre-wrap;
      }

      .rag-welcome {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        text-align: left;
        padding: ${isBubbles ? '24px' : '20px'};
      }

      .rag-welcome-centered {
        flex: 1;
        align-items: center;
        justify-content: center;
        text-align: center;
      }

      .rag-welcome h4 {
        font-size: ${isBubbles ? '16px' : isMinimal ? '14px' : '15px'};
        font-weight: ${isBubbles ? '500' : '400'};
        color: ${isBubbles ? colors.text : colors.textSecondary};
        margin-bottom: 4px;
      }

      .rag-welcome-sub {
        font-size: ${isMinimal ? '12px' : '13px'};
        color: ${colors.textMuted};
      }

      .rag-typing {
        display: flex;
        gap: 4px;
        padding: 8px 0;
      }

      .rag-typing-dot {
        width: 6px;
        height: 6px;
        background: ${colors.textMuted};
        border-radius: 50%;
        animation: rag-bounce 1.4s infinite ease-in-out;
      }

      .rag-typing-dot:nth-child(1) { animation-delay: -0.32s; }
      .rag-typing-dot:nth-child(2) { animation-delay: -0.16s; }

      @keyframes rag-bounce {
        0%, 80%, 100% { opacity: 0.4; }
        40% { opacity: 1; }
      }

      .rag-suggested {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 8px;
        padding-top: 12px;
      }

      .rag-suggested-btn {
        padding: 8px 14px;
        font-size: 13px;
        border-radius: 10px;
        border: 1.5px solid ${theme === 'light' ? '#d4d4d8' : '#3f3f46'};
        background: transparent;
        color: ${colors.text};
        cursor: pointer;
        text-align: left;
        transition: all 0.15s;
        font-family: inherit;
        line-height: 1.4;
      }

      .rag-suggested-btn:hover {
        border-color: ${primaryColor};
        color: ${primaryColor};
        background: ${theme === 'light' ? 'rgba(0,0,0,0.02)' : 'rgba(255,255,255,0.03)'};
      }

      .rag-input-area {
        padding: ${inputAreaPad};
        flex-shrink: 0;
      }

      .rag-input-wrapper {
        display: flex;
        align-items: center;
        background: ${inputWrapperBg};
        border-radius: ${inputRadius};
        padding: ${inputPadding};
        transition: all 0.15s;
        ${inputWrapperBorder}
      }

      .rag-input-wrapper:focus-within {
        ${isMinimal ? `border-color: ${primaryColor}; box-shadow: 0 0 0 1px ${primaryColor}40;` : `box-shadow: 0 0 0 2px ${colors.focusRing};`}
      }

      .rag-input {
        flex: 1;
        border: none;
        background: transparent;
        color: ${colors.text};
        font-size: ${inputFontSize};
        resize: none;
        outline: none;
        max-height: 100px;
        min-height: 20px;
        line-height: 20px;
        padding: 0;
      }

      .rag-input::placeholder {
        color: ${colors.textMuted};
      }

      .rag-send-btn {
        width: ${sendBtnSize};
        height: ${sendBtnSize};
        border-radius: ${sendBtnRadius};
        background: ${sendBtnBg};
        border: none;
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        color: ${sendBtnColor};
        transition: all 0.15s;
        flex-shrink: 0;
      }

      .rag-send-btn:hover:not(:disabled) {
        ${isBubbles ? `opacity: 0.9;` : isMinimal ? `opacity: 0.9;` : `color: ${colors.text};`}
      }

      .rag-send-btn:disabled {
        ${isBubbles ? `background: ${sendBtnDisabledBg}; color: ${sendBtnDisabledColor}; cursor: not-allowed;`
        : isMinimal ? `background: ${sendBtnDisabledBg}; color: ${sendBtnDisabledColor}; opacity: 0.4; cursor: not-allowed;`
        : `opacity: 0.3; cursor: not-allowed;`}
      }

      .rag-send-btn svg {
        width: ${sendBtnIconSize};
        height: ${sendBtnIconSize};
      }

      .rag-mic-btn {
        border: 0;
        background: transparent;
        color: ${colors.textMuted};
        padding: 6px;
        cursor: pointer;
        flex-shrink: 0;
      }
      .rag-mic-btn[aria-pressed="true"] { color: ${primaryColor}; }
      .rag-mic-btn:disabled { opacity: .4; cursor: not-allowed; }
      .rag-mic-btn svg { width: 18px; height: 18px; display: block; }
      .rag-waveform { flex: 1; min-width: 0; width: 0; height: 32px; }
      .rag-waveform[hidden] { display: none; }
      .rag-transcribing { flex: 1; min-width: 0; display: flex; align-items: center; gap: 2px; height: 32px; overflow: hidden; }
      .rag-transcribing[hidden] { display: none; }
      .rag-transcribing i { flex: 0 0 3px; height: 100%; border-radius: 2px; background: ${primaryColor}; transform: scaleY(.12); animation: rag-wave 1.1s ease-in-out infinite; }
      @keyframes rag-wave { 0%, 100% { transform: scaleY(.12); opacity: .5; } 50% { transform: scaleY(.85); opacity: 1; } }
      .rag-voice-status { font-size: 11px; color: ${colors.textMuted}; padding: 4px 2px 0; }
      .rag-voice-status:empty { display: none; }

      .rag-powered {
        text-align: center;
        padding: 8px;
        font-size: 10px;
        color: ${colors.textMuted};
        border-top: 1px solid ${colors.border};
      }

      .rag-cursor {
        display: inline-block;
        width: 2px;
        height: 14px;
        background: ${colors.textMuted};
        margin-left: 2px;
        animation: rag-blink 0.8s infinite;
        vertical-align: text-bottom;
      }

      @keyframes rag-blink {
        0%, 50% { opacity: 1; }
        51%, 100% { opacity: 0; }
      }
    `;

    // Inject styles
    const styleSheet = document.createElement('style');
    styleSheet.textContent = styles;
    document.head.appendChild(styleSheet);

    // Build powered-by section
    const poweredByHtml = hideBranding
      ? ''
      : `<div class="rag-powered">Powered by Multi-Agent RAG SaaS</div>`;

    // Create widget
    const container = document.createElement('div');
    container.className = 'rag-widget-container';
    container.innerHTML = `
      <button class="rag-toggle-btn" aria-label="Open chat">
        ${selectedIcon}
        ${closeIcon}
      </button>
      <div class="rag-modal">
        <div class="rag-header">
          <div class="rag-header-text">
            <div>
              <h3 class="rag-title">Chat Assistant</h3>
              ${showHeaderSubtitle && subtitleText ? `<p class="rag-subtitle">${subtitleText}</p>` : ''}
            </div>
          </div>
          <div class="rag-header-actions">
          <button type="button" class="rag-close-btn rag-expand-btn" aria-label="Expand chat" title="Expand chat" aria-pressed="false">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 4H4v5 M15 4h5v5 M20 15v5h-5 M4 15v5h5"></path></svg>
          </button>
          <button type="button" class="rag-close-btn" aria-label="Close">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${isMinimal ? '2' : isBubbles ? '2.5' : '2'}"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
          </button>
          </div>
        </div>
        <div class="rag-messages">
          ${(welcomeText || subtitleText) ? `<div class="rag-welcome ${suggestedMessages.length ? '' : 'rag-welcome-centered'}">
            ${welcomeText ? `<h4 class="rag-welcome-text">${welcomeText}</h4>` : ''}
            ${subtitleText ? `<p class="rag-welcome-sub">${subtitleText}</p>` : ''}
          </div>` : ''}
          <div class="rag-suggested" style="${suggestedMessages.length ? '' : 'display:none'}">
            ${suggestedMessages.map(msg => `<button class="rag-suggested-btn">${escapeHtml(msg)}</button>`).join('')}
          </div>
        </div>
        <button type="button" class="rag-booking-start" hidden>Book an appointment</button>
        <div class="rag-input-area">
          <div class="rag-input-wrapper">
            <canvas class="rag-waveform" aria-hidden="true" hidden></canvas>
            <div class="rag-transcribing" role="status" aria-label="Transcribing" hidden></div>
            <textarea class="rag-input" placeholder="${placeholderText}" rows="1"></textarea>
            <button type="button" class="rag-mic-btn" aria-label="Start voice recording" aria-pressed="false" title="Record voice message">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5m-4 0h8"/></svg>
            </button>
            <button class="rag-send-btn" disabled>
              ${sendIcon}
            </button>
          </div>
          <div class="rag-voice-status" role="status" aria-live="polite"></div>
        </div>
        ${poweredByHtml}
      </div>
    `;

    document.body.appendChild(container);

    // DOM elements
    const toggleBtn = container.querySelector('.rag-toggle-btn');
    const modal = container.querySelector('.rag-modal');
    const closeBtn = container.querySelector('.rag-close-btn[aria-label="Close"]');
    const expandBtn = container.querySelector('.rag-expand-btn');
    const bookingStart = container.querySelector('.rag-booking-start');
    const messagesContainer = container.querySelector('.rag-messages');
    const input = container.querySelector('.rag-input');
    const sendBtn = container.querySelector('.rag-send-btn');
    const micBtn = container.querySelector('.rag-mic-btn');
    const voiceStatus = container.querySelector('.rag-voice-status');
    const waveform = container.querySelector('.rag-waveform');
    const transcribing = container.querySelector('.rag-transcribing');
    transcribing.innerHTML = Array.from({ length: 60 }, (_, i) => `<i style="animation-delay:${((i % 12) * 0.09).toFixed(2)}s"></i>`).join('');
    function showTranscribing(on) {
      transcribing.hidden = !on;
      input.style.display = on ? 'none' : '';
    }
    let stopWaveform = () => {};
    let recorder = null;
    let recordingTimer = null;
    let recordingStream = null;

    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) micBtn.hidden = true;

    // Scrolling bars that follow the microphone volume (matches VoiceWaveform.tsx in the admin preview)
    function startWaveform(stream) {
      const draw = waveform.getContext('2d');
      if (!draw || !window.AudioContext) return;
      const barStep = 5;
      const audio = new AudioContext();
      audio.resume().catch(() => {});
      const analyser = audio.createAnalyser();
      audio.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const levels = [];
      let lastSample = 0;
      let frame = 0;

      function render(now) {
        frame = requestAnimationFrame(render);
        if (now - lastSample < 50) return;
        lastSample = now;

        analyser.getByteTimeDomainData(samples);
        const power = samples.reduce((sum, value) => sum + ((value - 128) / 128) ** 2, 0);
        levels.push(Math.min(1, Math.sqrt(power / samples.length) * 7));

        const width = waveform.clientWidth;
        const height = waveform.clientHeight;
        const scale = window.devicePixelRatio || 1;
        waveform.width = width * scale;
        waveform.height = height * scale;
        draw.scale(scale, scale);
        draw.fillStyle = primaryColor;
        const count = Math.floor(width / barStep);
        levels.splice(0, levels.length - Math.max(count, 1));
        for (let i = 0; i < count; i++) {
          const level = levels[levels.length - count + i] || 0;
          const bar = Math.max(3, level * height);
          draw.beginPath();
          draw.roundRect ? draw.roundRect(i * barStep, (height - bar) / 2, 3, bar, 1.5) : draw.rect(i * barStep, (height - bar) / 2, 3, bar);
          draw.fill();
        }
      }

      waveform.hidden = false;
      input.style.display = 'none';
      frame = requestAnimationFrame(render);
      stopWaveform = () => {
        stopWaveform = () => {};
        cancelAnimationFrame(frame);
        audio.close().catch(() => {});
        waveform.hidden = true;
        input.style.display = '';
      };
    }

    async function toggleRecording() {
      if (recorder?.state === 'recording') {
        recorder.stop();
        return;
      }
      micBtn.disabled = true;
      voiceStatus.textContent = '';
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mimeType = ['audio/webm', 'audio/ogg', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type));
        if (!mimeType) {
          stream.getTracks().forEach(track => track.stop());
          throw new Error('Voice recording is not supported in this browser.');
        }
        recordingStream = stream;
        const chunks = [];
        let recordingFailed = false;
        recorder = new MediaRecorder(stream, { mimeType });
        recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
        recorder.onerror = () => {
          recordingFailed = true;
          voiceStatus.textContent = 'Recording failed. Please try again.';
          if (recorder.state === 'recording') recorder.stop();
        };
        recorder.onstop = async () => {
          clearTimeout(recordingTimer);
          stopWaveform();
          stream.getTracks().forEach(track => track.stop());
          recordingStream = null;
          micBtn.setAttribute('aria-pressed', 'false');
          micBtn.setAttribute('aria-label', 'Start voice recording');
          micBtn.disabled = true;
          if (recordingFailed) {
            micBtn.disabled = false;
            return;
          }
          const audio = new Blob(chunks, { type: mimeType });
          if (!audio.size || audio.size > 10 * 1024 * 1024) {
            voiceStatus.textContent = 'Recording is empty or too large.';
            micBtn.disabled = false;
            return;
          }
          showTranscribing(true);
          try {
            const response = await fetch(`${apiUrl}/public/chatbot/${companySlug}/transcribe`, {
              method: 'POST', headers: { 'Content-Type': mimeType }, body: audio
            });
            if (!response.ok) throw new Error((await response.json()).detail || 'Transcription failed');
            const { transcript } = await response.json();
            input.value = [input.value.trim(), transcript].filter(Boolean).join(' ');
            autoResize();
            updateSendButton();
            input.focus();
            voiceStatus.textContent = '';
          } catch (error) {
            voiceStatus.textContent = error.message || 'Transcription failed. Please try again.';
          } finally {
            showTranscribing(false);
            micBtn.disabled = false;
          }
        };
        recorder.start();
        micBtn.setAttribute('aria-pressed', 'true');
        micBtn.setAttribute('aria-label', 'Stop voice recording');
        micBtn.disabled = false;
        micBtn.focus(); // Enter on the focused button stops the recording
        voiceStatus.textContent = '';
        recordingTimer = setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, 60000);
        try { startWaveform(stream); } catch { /* Recording works without the waveform. */ }
      } catch (error) {
        recordingStream?.getTracks().forEach(track => track.stop());
        recordingStream = null;
        voiceStatus.textContent = error.message || 'Microphone access failed.';
        micBtn.disabled = false;
      }
    }
    const headerTitle = container.querySelector('.rag-title');

    async function fetchBookingStatus() {
      try {
        const response = await fetch(`${apiUrl}/public/chatbot/${companySlug}/booking`);
        if (response.ok) {
          const { enabled } = await response.json();
          bookingStart.hidden = !enabled;
        }
      } catch {
        bookingStart.hidden = true;
      }
    }

    function setExpanded(expanded) {
      modal.classList.toggle('expanded', expanded);
      const label = expanded ? 'Restore chat size' : 'Expand chat';
      expandBtn.setAttribute('aria-label', label);
      expandBtn.setAttribute('aria-pressed', String(expanded));
      expandBtn.title = label;
      expandBtn.querySelector('path').setAttribute('d', expanded
        ? 'M4 9h5V4 M20 9h-5V4 M15 20v-5h5 M9 20v-5H4'
        : 'M9 4H4v5 M15 4h5v5 M20 15v5h-5 M4 15v5h5');
      scrollToBottom();
    }

    // Fetch company info
    async function fetchCompanyInfo() {
      try {
        const response = await fetch(`${apiUrl}/public/chatbot/${companySlug}`);
        if (response.ok) {
          companyInfo = await response.json();
          if (companyInfo.chatbot_title) {
            headerTitle.textContent = companyInfo.chatbot_title;
          }
        }
      } catch (e) {
        console.error('Multi-Agent RAG SaaS Widget: Failed to fetch company info');
      }
    }

    function openChat() {
      isOpen = true;
      modal.classList.add('open');
      toggleBtn.classList.add('open');
      setTimeout(() => input.focus(), 100);
      if (!companyInfo) fetchCompanyInfo();

    }

    function closeChat() {
      isOpen = false;
      modal.classList.remove('open');
      setExpanded(false);
      toggleBtn.classList.remove('open');
    }

    function toggleChat() {
      if (isOpen) closeChat();
      else openChat();
    }

    function escapeHtml(text) {
      const div = document.createElement('div');
      div.textContent = text;
      return div.innerHTML;
    }

    function renderMarkdown(text) {
      let html = escapeHtml(text);

      // Code blocks
      html = html.replace(/```(\w*)\n?([\s\S]*?)```/g, (_m, _lang, code) =>
        `<pre class="ce-code-block"><code>${code.trim()}</code></pre>`
      );

      // Inline code
      html = html.replace(/`([^`]+)`/g, '<code class="ce-inline-code">$1</code>');

      // Bold
      html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

      // Italic (single * not adjacent to another *)
      html = html.replace(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/g, '<em>$1</em>');

      // Headings — render as bold text, not actual <h> tags (keeps it subtle in chat)
      html = html.replace(/^#{1,6}\s+(.+)$/gm, '<strong>$1</strong>');

      // Unordered list items
      html = html.replace(/^[*-]\s+(.+)$/gm, '<li>$1</li>');
      html = html.replace(/((?:<li>.*?<\/li>\s*)+)/g, '<ul class="ce-list">$1</ul>');

      // Ordered list items
      html = html.replace(/^\d+\.\s+(.+)$/gm, '<li>$1</li>');
      // Only wrap orphan <li> not already in <ul>
      html = html.replace(/(?<!<\/ul>)\s*((?:<li>.*?<\/li>\s*)+)/g, '<ol class="ce-list">$1</ol>');

      // Line breaks
      html = html.replace(/\n/g, '<br>');

      // Clean up <br> around block elements
      html = html.replace(/<br>\s*(<\/?(?:ul|ol|li|pre))/g, '$1');
      html = html.replace(/(<\/(?:ul|ol|pre)>)\s*<br>/g, '$1');

      return html;
    }

    function scrollToBottom() {
      messagesContainer.scrollTop = messagesContainer.scrollHeight;
    }

    function addBotMessage(content) {
      const welcome = messagesContainer.querySelector('.rag-welcome');
      if (welcome) welcome.remove();

      const div = document.createElement('div');
      div.className = 'rag-message bot-msg';

      div.innerHTML = `<div class="rag-message-content">${renderMarkdown(content)}</div>`;
      messagesContainer.appendChild(div);
      scrollToBottom();
      return div;
    }

    function addMessage(content, isUser = false) {
      if (!isUser) return addBotMessage(content);

      const welcome = messagesContainer.querySelector('.rag-welcome');
      if (welcome) welcome.remove();

      const div = document.createElement('div');
      div.className = 'rag-message user';
      div.innerHTML = `<div class="rag-message-content">${escapeHtml(content)}</div>`;
      messagesContainer.appendChild(div);
      scrollToBottom();
      return div;
    }

    function showTyping() {
      const div = document.createElement('div');
      div.className = 'rag-message bot-msg';
      div.id = 'rag-typing';

      div.innerHTML = `<div class="rag-typing"><div class="rag-typing-dot"></div><div class="rag-typing-dot"></div><div class="rag-typing-dot"></div></div>`;
      messagesContainer.appendChild(div);
      scrollToBottom();
    }

    function hideTyping() {
      const el = document.getElementById('rag-typing');
      if (el) el.remove();
    }

    function renderBooking(reply) {
      bookingState = reply.state;
      if (reply.receipt) bookingReceipt = reply.receipt;
      const bubble = addBotMessage('');
      const content = bubble.querySelector('.rag-message-content');
      content.style.whiteSpace = 'pre-wrap';
      content.textContent = reply.message;
      input.inputMode = reply.input_kind === 'email' ? 'email'
        : reply.input_kind === 'phone' ? 'tel' : 'text';
      scrollToBottom();

      const choices = reply.choices.filter(choice => choice.action !== 'cancel');
      if (!choices.length && !reply.available_dates?.length) return;
      const controls = document.createElement('div');
      controls.className = 'rag-booking-controls';
      if (reply.input_kind === 'date') {
        const calendar = document.createElement('select');
        calendar.add(new Option('Choose a date', ''));
        for (const day of reply.available_dates) {
          const label = new Date(day + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
          calendar.add(new Option(label, day));
        }
        calendar.setAttribute('aria-label', 'Appointment date');
        const choose = document.createElement('button');
        choose.type = 'button';
        choose.textContent = 'Show times';
        choose.disabled = true;
        calendar.addEventListener('change', () => { choose.disabled = !calendar.value; });
        choose.addEventListener('click', () => {
          if (calendar.value) sendMessage(calendar.value, undefined, calendar.selectedOptions[0].textContent);
          else calendar.focus();
        });
        controls.append(calendar, choose);
      }
      for (const choice of choices) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = choice.label;
        if (choice.action === 'confirm') button.className = 'rag-booking-confirm';
        button.addEventListener('click', () => sendMessage(choice.label, choice.action));
        controls.appendChild(button);
      }
      messagesContainer.appendChild(controls);
      scrollToBottom();
    }

    async function sendMessage(directMessage, action, shownText) {
      const message = (typeof directMessage === 'string' ? directMessage : input.value).trim();
      if (!message || isLoading) return;

      isLoading = true;
      input.value = '';
      input.style.height = 'auto';
      sendBtn.disabled = true;
      hideSuggested();

      const oldControls = messagesContainer.querySelector('.rag-booking-controls');
      oldControls?.remove();
      bookingStart.disabled = true;
      addMessage(shownText || message, true);
      showTyping();

      try {
        const response = await fetch(`${apiUrl}/public/chatbot/${companySlug}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ message, chat_id: chatId, booking: { state: bookingState, action, receipt: bookingReceipt, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } })
        });

        if (response.status === 410) {
          hideTyping();
          bookingState = null;
          input.inputMode = 'text';
          addBotMessage('Your booking session expired. Ask to book an appointment to start again.');
          return;
        }
        if (!response.ok) throw new Error('Failed');
        if (response.headers.get('Content-Type')?.includes('application/json')) {
          const reply = await response.json();
          hideTyping();
          renderBooking(reply);
          return;
        }

        if (response.headers.get('X-Booking-Closed')) {
          bookingState = null;
          input.inputMode = 'text';
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let pending = '';
        let aiDiv = null;
        let fullResponse = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          pending += decoder.decode(value, { stream: true });
          const lines = pending.split('\n');
          pending = lines.pop();

          for (const line of lines) {
            if (!line.startsWith('data: ')) continue;
            const data = JSON.parse(line.slice(6));
            if (data.type === 'start') {
              chatId = data.chat_id;
            } else if (data.type === 'chunk' && data.content) {
              fullResponse += data.content;
              if (!aiDiv) {
                hideTyping();
                aiDiv = addBotMessage('');
              }
              aiDiv.querySelector('.rag-message-content').innerHTML = renderMarkdown(fullResponse) + '<span class="rag-cursor"></span>';
              scrollToBottom();
            } else if (data.type === 'error') {
              throw new Error(data.error);
            }
          }
        }
        if (aiDiv) aiDiv.querySelector('.rag-message-content').innerHTML = renderMarkdown(fullResponse);

        // Safety: hide typing if no chunks arrived
        hideTyping();

        messages.push({ role: 'user', content: message });
        messages.push({ role: 'assistant', content: fullResponse });

        // A question asked during a booking leaves the booking open
        if (oldControls && bookingState) {
          messagesContainer.appendChild(oldControls);
          scrollToBottom();
        }

      } catch (e) {
        hideTyping();
        addBotMessage('Sorry, something went wrong. Please try again.');
        if (oldControls && bookingState) messagesContainer.appendChild(oldControls);
      } finally {
        isLoading = false;
        bookingStart.disabled = Boolean(bookingState);
        updateSendButton();
      }
    }

    function updateSendButton() {
      sendBtn.disabled = !input.value.trim() || isLoading;
    }

    function autoResize() {
      input.style.height = 'auto';
      input.style.height = Math.min(input.scrollHeight, 100) + 'px';
    }

    // Suggested messages
    const suggestedContainer = container.querySelector('.rag-suggested');
    function hideSuggested() {
      if (suggestedContainer) suggestedContainer.style.display = 'none';
    }

    container.querySelectorAll('.rag-suggested-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        input.value = btn.textContent;
        hideSuggested();
        sendMessage();
      });
    });

    // Events
    toggleBtn.addEventListener('click', toggleChat);
    closeBtn.addEventListener('click', closeChat);
    expandBtn.addEventListener('click', () => setExpanded(!modal.classList.contains('expanded')));
    bookingStart.addEventListener('click', () => sendMessage('Book an appointment', 'start'));
    sendBtn.addEventListener('click', sendMessage);
    micBtn.addEventListener('click', toggleRecording);
    // Enter also stops the recording when nothing on the page has focus
    document.addEventListener('keydown', event => {
      if (event.key !== 'Enter' || event.target !== document.body || recorder?.state !== 'recording') return;
      event.preventDefault();
      recorder.stop();
    });
    input.addEventListener('input', () => { updateSendButton(); autoResize(); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); } });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !isOpen || !container.contains(document.activeElement)) return;
      if (modal.classList.contains('expanded')) setExpanded(false);
      else closeChat();
    });

    fetchCompanyInfo();
    fetchBookingStatus();

    // Auto-open after delay
    if (autoOpenDelay > 0) {
      setTimeout(() => {
        if (!isOpen) openChat();
      }, autoOpenDelay * 1000);
    }
  }

  // Start loading
  loadAndInit();
})();
