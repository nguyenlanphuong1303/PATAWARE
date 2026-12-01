// ==========================================================
// PATAWARE - Widget Trợ lý AI (dùng chung cho trang chủ và trang kết quả)
// Chèn khung chat vào cuối trang rồi khởi chạy. Giữ nguyên toàn bộ id/class cũ.
// ==========================================================
document.body.insertAdjacentHTML('beforeend', `
    <div id="pataware-chat-widget" style="position: fixed; bottom: 20px; right: 20px; z-index: 9999; font-family: inherit;">
      <!-- Nút bật/tắt chat -->
      <button id="chat-toggle-btn" style="background: linear-gradient(135deg, #0284c7, #2563eb); color: #ffffff; border: none; padding: 12px 20px; border-radius: 50px; cursor: pointer; font-weight: 700; font-size: 14px; box-shadow: 0 10px 25px -5px rgba(2, 132, 199, 0.4); display: flex; align-items: center; gap: 8px; transition: all 0.2s ease;">
        <i class="fa-solid fa-robot" style="font-size: 16px;"></i>
        <span>Tư vấn AI Pataware</span>
      </button>
      
      <!-- Hộp thoại chat phong cách Gemini đa phiên (Giao diện Sáng & Dễ nhìn) -->
      <div id="chat-box" style="display: none; width: 640px; height: 530px; max-width: calc(100vw - 30px); max-height: calc(100vh - 90px); background: #ffffff; border: 1px solid #cbd5e1; border-radius: 18px; flex-direction: row; box-shadow: 0 25px 60px -15px rgba(0,0,0,0.25); overflow: hidden; margin-bottom: 12px; position: relative;">
        
        <!-- Cột bên trái: Sidebar Lịch sử giống Gemini -->
        <div id="chat-sidebar" style="width: 230px; min-width: 230px; background: #f8fafc; border-right: 1px solid #e2e8f0; display: flex; flex-direction: column; transition: all 0.25s ease; z-index: 10;">
          <!-- Top logo & thương hiệu Gemini -->
          <div style="padding: 14px 14px 10px 14px; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid #f1f5f9;">
            <div style="display: flex; align-items: center; gap: 8px;">
              <span style="font-size: 18px; background: linear-gradient(135deg, #0284c7, #6366f1, #ec4899); -webkit-background-clip: text; -webkit-text-fill-color: transparent;">
                <i class="fa-solid fa-wand-magic-sparkles"></i>
              </span>
              <span style="font-weight: 800; font-size: 15px; color: #0f172a; letter-spacing: -0.3px;">Gemini AI</span>
            </div>
            <button id="sidebar-close-btn" type="button" title="Thu gọn danh sách" class="sm:hidden" style="background: transparent; border: none; color: #64748b; cursor: pointer; font-size: 16px; padding: 2px;">
              <i class="fa-solid fa-xmark"></i>
            </button>
          </div>

          <!-- Nút Tạo cuộc trò chuyện mới (New chat) -->
          <div style="padding: 10px 12px 8px 12px;">
            <button id="btn-new-chat" type="button" style="width: 100%; background: #ffffff; color: #0f172a; border: 1px solid #cbd5e1; border-radius: 9999px; padding: 9px 16px; font-size: 13px; font-weight: 700; cursor: pointer; display: flex; align-items: center; gap: 10px; box-shadow: 0 1px 3px rgba(0,0,0,0.06); transition: all 0.2s;" onmouseover="this.style.background='#f1f5f9'; this.style.borderColor='#94a3b8';" onmouseout="this.style.background='#ffffff'; this.style.borderColor='#cbd5e1';">
              <i class="fa-regular fa-pen-to-square text-sky-600" style="font-size: 14px;"></i>
              <span>Đoạn chat mới</span>
            </button>
          </div>

          <!-- Tiêu đề danh mục "Gần đây" -->
          <div style="padding: 6px 14px 6px 14px; font-size: 11px; font-weight: 800; color: #64748b; display: flex; justify-content: space-between; align-items: center; text-transform: uppercase; letter-spacing: 0.5px;">
            <span>Gần đây</span>
            <span id="session-count-label" style="font-size: 10px; color: #94a3b8;"></span>
          </div>

          <!-- Danh sách các đoạn chat trước đây -->
          <div id="chat-session-list" style="flex: 1; overflow-y: auto; padding: 4px 8px; display: flex; flex-direction: column; gap: 4px;">
            <!-- Render động danh sách session -->
          </div>

          <!-- Footer Sidebar: Xóa toàn bộ lịch sử -->
          <div style="padding: 10px 12px; border-top: 1px solid #e2e8f0; display: flex; justify-content: space-between; align-items: center; background: #ffffff;">
            <button id="chat-clear-all-btn" type="button" style="background: transparent; border: none; color: #64748b; font-size: 11px; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 6px; padding: 4px; transition: color 0.2s;" onmouseover="this.style.color='#ef4444'" onmouseout="this.style.color='#64748b'">
              <i class="fa-solid fa-trash-can"></i>
              <span>Xóa tất cả</span>
            </button>
            <span style="font-size: 10px; color: #94a3b8; font-weight: 600;">Pataware AI</span>
          </div>
        </div>

        <!-- Cột bên phải: Vùng trò chuyện chính -->
        <div id="chat-main" style="flex: 1; display: flex; flex-direction: column; background: #f8fafc; min-width: 0; position: relative;">
          <!-- Thanh Header -->
          <div style="background: linear-gradient(135deg, #0284c7, #2563eb); color: white; padding: 12px 14px; font-weight: 700; font-size: 13px; display: flex; justify-content: space-between; align-items: center; box-shadow: 0 2px 4px rgba(0,0,0,0.06);">
            <div style="display: flex; align-items: center; gap: 10px; min-width: 0;">
              <button id="sidebar-toggle-btn" type="button" title="Ẩn/Hiện thanh lịch sử" style="background: rgba(255,255,255,0.18); border: none; color: #ffffff; cursor: pointer; font-size: 13px; width: 28px; height: 28px; border-radius: 6px; display: flex; align-items: center; justify-content: center; transition: background 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.3)'" onmouseout="this.style.background='rgba(255,255,255,0.18)'">
                <i class="fa-solid fa-bars"></i>
              </button>
              <div style="display: flex; align-items: center; gap: 7px; min-width: 0;">
                <span style="width: 8px; height: 8px; background: #4ade80; border-radius: 50%; display: inline-block; flex-shrink: 0; box-shadow: 0 0 6px #4ade80;"></span>
                <span id="active-session-title" style="white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 220px; font-size: 13px; font-weight: 700;">Trợ lý AI Pataware</span>
              </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px;">
              <button id="theme-toggle-btn" type="button" title="Chuyển chế độ Sáng / Tối" style="background: rgba(255,255,255,0.18); border: none; color: #ffffff; cursor: pointer; font-size: 12px; width: 28px; height: 28px; border-radius: 6px; display: flex; align-items: center; justify-content: center; transition: background 0.2s;" onmouseover="this.style.background='rgba(255,255,255,0.3)'" onmouseout="this.style.background='rgba(255,255,255,0.18)'">
                <i class="fa-solid fa-moon"></i>
              </button>
              <button id="chat-close-btn" title="Đóng" style="background: transparent; border: none; color: #ffffff; cursor: pointer; font-size: 18px; line-height: 1; padding: 2px 6px; border-radius: 4px;" onmouseover="this.style.background='rgba(255,255,255,0.2)'" onmouseout="this.style.background='transparent'">&times;</button>
            </div>
          </div>

          <!-- Vùng tin nhắn -->
          <div id="chat-messages" style="flex: 1; padding: 14px; overflow-y: auto; font-size: 13px; line-height: 1.6; color: #0f172a; display: flex; flex-direction: column; gap: 12px; background: #f8fafc;">
          </div>

          <!-- Khung soạn tin nhắn -->
          <div style="display: flex; border-top: 1px solid #e2e8f0; background: #ffffff; padding: 8px 12px; gap: 8px; align-items: center;">
            <input type="text" id="chat-input" placeholder="Hỏi về số điện thoại, tài khoản, link lừa đảo..." style="flex: 1; background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 10px; padding: 10px 14px; color: #0f172a; font-size: 13px; outline: none; transition: all 0.2s;" onfocus="this.style.borderColor='#0284c7'; this.style.background='#ffffff';" onblur="this.style.borderColor='#cbd5e1'; this.style.background='#f1f5f9';">
            <button id="chat-send" style="background: linear-gradient(135deg, #0284c7, #2563eb); color: #ffffff; border: none; padding: 10px 18px; border-radius: 10px; cursor: pointer; font-weight: 700; font-size: 13px; display: flex; align-items: center; gap: 6px; box-shadow: 0 4px 10px rgba(2, 132, 199, 0.25); transition: all 0.2s;" onmouseover="this.style.opacity='0.92';" onmouseout="this.style.opacity='1';">
              <span>Gửi</span>
              <i class="fa-solid fa-paper-plane text-xs"></i>
            </button>
          </div>
        </div>
      </div>
    </div>
`);

      // ========================================================
      // QUẢN LÝ LỊCH SỬ CHAT ĐA PHIÊN PHONG CÁCH GEMINI (GIAO DIỆN SÁNG & DỄ NHÌN)
      // ========================================================
      const SESSIONS_STORAGE_KEY = 'pataware_ai_chat_sessions_v2';
      const ACTIVE_SESSION_KEY = 'pataware_ai_active_session_id';
      const OLD_SINGLE_CHAT_KEY = 'pataware_ai_chat_history';
      const THEME_STORAGE_KEY = 'pataware_chat_theme';

      const toggleBtn = document.getElementById('chat-toggle-btn');
      const chatBox = document.getElementById('chat-box');
      const chatSidebar = document.getElementById('chat-sidebar');
      const chatMain = document.getElementById('chat-main');
      const closeBtn = document.getElementById('chat-close-btn');
      const sidebarCloseBtn = document.getElementById('sidebar-close-btn');
      const sidebarToggleBtn = document.getElementById('sidebar-toggle-btn');
      const themeToggleBtn = document.getElementById('theme-toggle-btn');
      const btnNewChat = document.getElementById('btn-new-chat');
      const clearAllBtn = document.getElementById('chat-clear-all-btn');
      const sessionListEl = document.getElementById('chat-session-list');
      const sessionCountLabel = document.getElementById('session-count-label');
      const activeTitleEl = document.getElementById('active-session-title');
      const messagesContainer = document.getElementById('chat-messages');
      const inputField = document.getElementById('chat-input');
      const sendBtn = document.getElementById('chat-send');

      let currentTheme = localStorage.getItem(THEME_STORAGE_KEY) || 'light';

      const DEFAULT_GREETING_HTML = `
        <div style="text-align: left;">
          <div style="display: inline-block; background: #ffffff; color: #0f172a; border: 1px solid #e2e8f0; padding: 14px 16px; border-radius: 14px; border-top-left-radius: 2px; max-width: 90%; line-height: 1.6; box-shadow: 0 2px 6px -1px rgba(0,0,0,0.06);">
            👋 Chào bạn! Tôi là <strong>Trợ lý AI Pataware</strong>.<br>Bạn cần tư vấn về số điện thoại, tài khoản ngân hàng, đường link hay tình huống lừa đảo nào?
          </div>
        </div>
      `;

      let chatSessions = [];
      let currentSessionId = null;

      // Áp dụng giao diện Sáng / Tối
      function applyTheme(theme) {
        currentTheme = theme;
        localStorage.setItem(THEME_STORAGE_KEY, theme);

        if (!themeToggleBtn) return;
        const icon = themeToggleBtn.querySelector('i');

        if (theme === 'dark') {
          if (icon) icon.className = 'fa-solid fa-sun';
          chatBox.style.background = '#090d16';
          chatBox.style.borderColor = '#1e293b';
          chatSidebar.style.background = '#060a12';
          chatSidebar.style.borderColor = '#1e293b';
          chatMain.style.background = '#0d1322';
          messagesContainer.style.background = '#0d1322';
          inputField.style.background = '#070b14';
          inputField.style.borderColor = '#1e293b';
          inputField.style.color = '#f8fafc';
        } else {
          // Giao diện Sáng tinh tế (Light Theme)
          if (icon) icon.className = 'fa-solid fa-moon';
          chatBox.style.background = '#ffffff';
          chatBox.style.borderColor = '#cbd5e1';
          chatSidebar.style.background = '#f8fafc';
          chatSidebar.style.borderColor = '#e2e8f0';
          chatMain.style.background = '#f8fafc';
          messagesContainer.style.background = '#f8fafc';
          inputField.style.background = '#f1f5f9';
          inputField.style.borderColor = '#cbd5e1';
          inputField.style.color = '#0f172a';
        }

        renderSessionList();
        renderCurrentMessages();
      }

      if (themeToggleBtn) {
        themeToggleBtn.onclick = () => {
          applyTheme(currentTheme === 'light' ? 'dark' : 'light');
        };
      }

      // 1. Khởi tạo danh sách phiên chat
      function initChatSessions() {
        try {
          const raw = localStorage.getItem(SESSIONS_STORAGE_KEY);
          if (raw) {
            chatSessions = JSON.parse(raw);
          }
        } catch (e) {
          chatSessions = [];
        }

        // Chuyển đổi dữ liệu cũ nếu có
        if (!Array.isArray(chatSessions) || chatSessions.length === 0) {
          try {
            const oldRaw = localStorage.getItem(OLD_SINGLE_CHAT_KEY);
            if (oldRaw) {
              const oldMessages = JSON.parse(oldRaw);
              if (Array.isArray(oldMessages) && oldMessages.length > 0) {
                const firstUser = oldMessages.find(m => m.sender === 'user');
                const title = firstUser ? makeSessionTitle(firstUser.html || 'Cuộc trò chuyện trước') : 'Cuộc trò chuyện trước';
                chatSessions = [{
                  id: 'session_' + Date.now(),
                  title: title,
                  messages: oldMessages,
                  createdAt: Date.now(),
                  updatedAt: Date.now()
                }];
              }
            }
          } catch (e) {}
        }

        if (!Array.isArray(chatSessions) || chatSessions.length === 0) {
          const defaultSession = {
            id: 'session_' + Date.now(),
            title: 'Cuộc trò chuyện mới',
            messages: [],
            createdAt: Date.now(),
            updatedAt: Date.now()
          };
          chatSessions = [defaultSession];
        }

        currentSessionId = localStorage.getItem(ACTIVE_SESSION_KEY);
        if (!currentSessionId || !chatSessions.some(s => s.id === currentSessionId)) {
          currentSessionId = chatSessions[0].id;
        }

        saveChatSessions();
        applyTheme(currentTheme);
      }

      function saveChatSessions() {
        try {
          localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(chatSessions));
          localStorage.setItem(ACTIVE_SESSION_KEY, currentSessionId);
        } catch (e) {
          console.error("Lỗi lưu sessions:", e);
        }
      }

      function makeSessionTitle(text) {
        let clean = text.replace(/<[^>]*>/g, '').trim().replace(/\s+/g, ' ');
        if (!clean) return 'Cuộc trò chuyện mới';
        if (clean.length > 25) {
          clean = clean.slice(0, 25) + '...';
        }
        return clean.charAt(0).toUpperCase() + clean.slice(1);
      }

      // 2. Render danh sách các cuộc trò chuyện bên Sidebar
      function renderSessionList() {
        if (!sessionListEl) return;
        sessionListEl.innerHTML = '';

        if (sessionCountLabel) {
          sessionCountLabel.textContent = `(${chatSessions.length})`;
        }

        const isLight = currentTheme === 'light';

        chatSessions.forEach(session => {
          const isActive = session.id === currentSessionId;
          const itemEl = document.createElement('div');
          
          if (isLight) {
            itemEl.style.cssText = `
              display: flex;
              align-items: center;
              justify-content: space-between;
              padding: 9px 12px;
              border-radius: 10px;
              cursor: pointer;
              transition: all 0.15s ease;
              background: ${isActive ? '#e0f2fe' : 'transparent'};
              border: 1px solid ${isActive ? '#bae6fd' : 'transparent'};
              color: ${isActive ? '#0284c7' : '#334155'};
              font-weight: ${isActive ? '700' : '500'};
              font-size: 12.5px;
            `;

            itemEl.onmouseover = () => {
              if (!isActive) itemEl.style.background = '#f1f5f9';
              const del = itemEl.querySelector('.session-del-btn');
              if (del) del.style.opacity = '1';
            };
            itemEl.onmouseout = () => {
              if (!isActive) itemEl.style.background = 'transparent';
              const del = itemEl.querySelector('.session-del-btn');
              if (del && !isActive) del.style.opacity = '0';
            };
          } else {
            // Dark Mode
            itemEl.style.cssText = `
              display: flex;
              align-items: center;
              justify-content: space-between;
              padding: 8px 10px;
              border-radius: 8px;
              cursor: pointer;
              transition: all 0.15s ease;
              background: ${isActive ? '#1e293b' : 'transparent'};
              border: 1px solid ${isActive ? '#334155' : 'transparent'};
              color: ${isActive ? '#38bdf8' : '#cbd5e1'};
              font-weight: ${isActive ? '600' : '400'};
              font-size: 12px;
            `;

            itemEl.onmouseover = () => {
              if (!isActive) itemEl.style.background = 'rgba(30, 41, 59, 0.6)';
              const del = itemEl.querySelector('.session-del-btn');
              if (del) del.style.opacity = '1';
            };
            itemEl.onmouseout = () => {
              if (!isActive) itemEl.style.background = 'transparent';
              const del = itemEl.querySelector('.session-del-btn');
              if (del && !isActive) del.style.opacity = '0';
            };
          }

          itemEl.onclick = () => {
            switchSession(session.id);
            if (window.innerWidth < 640 && chatSidebar) {
              chatSidebar.style.display = 'none';
            }
          };

          const titleSpan = document.createElement('span');
          titleSpan.style.cssText = 'white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 155px; pointer-events: none;';
          titleSpan.title = session.title;
          titleSpan.textContent = session.title;

          const delBtn = document.createElement('button');
          delBtn.className = 'session-del-btn';
          delBtn.type = 'button';
          delBtn.title = 'Xóa đoạn chat này';
          delBtn.style.cssText = `
            background: transparent;
            border: none;
            color: ${isLight ? '#94a3b8' : '#64748b'};
            cursor: pointer;
            padding: 2px 4px;
            font-size: 11px;
            opacity: ${isActive ? '1' : '0'};
            transition: all 0.2s;
            border-radius: 4px;
          `;
          delBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i>';
          delBtn.onmouseover = (e) => { e.stopPropagation(); delBtn.style.color = '#ef4444'; };
          delBtn.onmouseout = (e) => { e.stopPropagation(); delBtn.style.color = isLight ? '#94a3b8' : '#64748b'; };
          delBtn.onclick = (e) => {
            e.stopPropagation();
            deleteSession(session.id);
          };

          itemEl.appendChild(titleSpan);
          itemEl.appendChild(delBtn);
          sessionListEl.appendChild(itemEl);
        });
      }

      // 3. Render tin nhắn của phiên đang chọn
      function renderCurrentMessages() {
        const session = chatSessions.find(s => s.id === currentSessionId);
        if (!session) return;

        if (activeTitleEl) {
          activeTitleEl.textContent = session.title || 'Trợ lý AI Pataware';
          activeTitleEl.title = session.title;
        }

        messagesContainer.innerHTML = '';
        if (!session.messages || session.messages.length === 0) {
          messagesContainer.innerHTML = DEFAULT_GREETING_HTML;
          return;
        }

        const isLight = currentTheme === 'light';

        session.messages.forEach(msg => {
          if (msg.sender === 'user') {
            messagesContainer.innerHTML += `
              <div style="text-align: right;">
                <div style="display: inline-block; background: linear-gradient(135deg, #0284c7, #2563eb); color: #ffffff; padding: 10px 15px; border-radius: 14px; border-top-right-radius: 2px; max-width: 85%; word-break: break-word; box-shadow: 0 4px 10px rgba(2, 132, 199, 0.25);">
                  ${msg.html}
                </div>
              </div>
            `;
          } else {
            messagesContainer.innerHTML += `
              <div style="text-align: left;">
                <div style="display: inline-block; background: ${isLight ? '#ffffff' : '#1e293b'}; color: ${isLight ? '#0f172a' : '#f1f5f9'}; border: 1px solid ${isLight ? '#e2e8f0' : '#334155'}; padding: 12px 16px; border-radius: 14px; border-top-left-radius: 2px; max-width: 90%; word-break: break-word; line-height: 1.6; box-shadow: ${isLight ? '0 2px 8px -1px rgba(0,0,0,0.06)' : 'none'};">
                  ${msg.html}
                </div>
              </div>
            `;
          }
        });
        messagesContainer.scrollTop = messagesContainer.scrollHeight;
      }

      // 4. Chuyển đổi giữa các cuộc trò chuyện
      function switchSession(id) {
        currentSessionId = id;
        saveChatSessions();
        renderSessionList();
        renderCurrentMessages();
        inputField.focus();
      }

      // 5. Bấm nút New Chat
      function createNewChat() {
        const active = chatSessions.find(s => s.id === currentSessionId);
        if (active && (!active.messages || active.messages.length === 0)) {
          inputField.focus();
          return;
        }

        const newSession = {
          id: 'session_' + Date.now(),
          title: 'Cuộc trò chuyện mới',
          messages: [],
          createdAt: Date.now(),
          updatedAt: Date.now()
        };

        chatSessions.unshift(newSession);
        currentSessionId = newSession.id;
        saveChatSessions();
        renderSessionList();
        renderCurrentMessages();
        inputField.focus();
      }

      // 6. Xóa một phiên trò chuyện
      function deleteSession(id) {
        chatSessions = chatSessions.filter(s => s.id !== id);
        if (chatSessions.length === 0) {
          const fresh = {
            id: 'session_' + Date.now(),
            title: 'Cuộc trò chuyện mới',
            messages: [],
            createdAt: Date.now(),
            updatedAt: Date.now()
          };
          chatSessions = [fresh];
          currentSessionId = fresh.id;
        } else if (currentSessionId === id) {
          currentSessionId = chatSessions[0].id;
        }

        saveChatSessions();
        renderSessionList();
        renderCurrentMessages();
      }

      // 7. Xóa tất cả phiên trò chuyện
      if (clearAllBtn) {
        clearAllBtn.onclick = () => {
          if (confirm("Bạn có chắc chắn muốn xóa tất cả lịch sử các cuộc trò chuyện không?")) {
            const fresh = {
              id: 'session_' + Date.now(),
              title: 'Cuộc trò chuyện mới',
              messages: [],
              createdAt: Date.now(),
              updatedAt: Date.now()
            };
            chatSessions = [fresh];
            currentSessionId = fresh.id;
            saveChatSessions();
            renderSessionList();
            renderCurrentMessages();
          }
        };
      }

      // 8. Bật/Tắt hiển thị thanh Sidebar bên trái
      if (sidebarToggleBtn) {
        sidebarToggleBtn.onclick = () => {
          if (!chatSidebar) return;
          const isCollapsed = chatSidebar.style.display === 'none';
          chatSidebar.style.display = isCollapsed ? 'flex' : 'none';
        };
      }

      if (sidebarCloseBtn) {
        sidebarCloseBtn.onclick = () => {
          if (chatSidebar) chatSidebar.style.display = 'none';
        };
      }

      if (btnNewChat) {
        btnNewChat.onclick = createNewChat;
      }

      toggleBtn.onclick = () => {
        const isHidden = chatBox.style.display === 'none' || !chatBox.style.display;
        chatBox.style.display = isHidden ? 'flex' : 'none';
        if (isHidden) {
          if (window.innerWidth >= 640 && chatSidebar) {
            chatSidebar.style.display = 'flex';
          }
          inputField.focus();
        }
      };

      if (closeBtn) {
        closeBtn.onclick = () => {
          chatBox.style.display = 'none';
        };
      }

      // 9. Gửi tin nhắn và tự động đặt tên cho phiên
      const sendUserMessage = async () => {
        const text = inputField.value.trim();
        if (!text) return;

        let activeSession = chatSessions.find(s => s.id === currentSessionId);
        if (!activeSession) {
          createNewChat();
          activeSession = chatSessions.find(s => s.id === currentSessionId);
        }

        // Tự động đặt tên cho đoạn chat từ câu hỏi đầu tiên
        if (!activeSession.messages || activeSession.messages.length === 0) {
          activeSession.title = makeSessionTitle(text);
          if (activeTitleEl) activeTitleEl.textContent = activeSession.title;
        }

        const safeUserText = text.replace(/</g, '&lt;').replace(/>/g, '&gt;');

        // Hiển thị và lưu tin nhắn người dùng
        messagesContainer.innerHTML += `
          <div style="text-align: right;">
            <div style="display: inline-block; background: linear-gradient(135deg, #0284c7, #2563eb); color: #ffffff; padding: 10px 15px; border-radius: 14px; border-top-right-radius: 2px; max-width: 85%; word-break: break-word; box-shadow: 0 4px 10px rgba(2, 132, 199, 0.25);">
              ${safeUserText}
            </div>
          </div>
        `;
        activeSession.messages.push({ sender: 'user', html: safeUserText, time: Date.now() });
        activeSession.updatedAt = Date.now();
        saveChatSessions();
        renderSessionList();

        inputField.value = '';
        messagesContainer.scrollTop = messagesContainer.scrollHeight;

        // Trạng thái AI suy nghĩ
        const loadingId = 'loading-' + Date.now();
        const isLight = currentTheme === 'light';
        messagesContainer.innerHTML += `
          <div id="${loadingId}" style="text-align: left;">
            <div style="display: inline-block; background: ${isLight ? '#ffffff' : '#1e293b'}; color: ${isLight ? '#64748b' : '#94a3b8'}; border: 1px solid ${isLight ? '#e2e8f0' : '#334155'}; padding: 9px 14px; border-radius: 12px; border-top-left-radius: 2px; font-size: 12px; box-shadow: ${isLight ? '0 1px 3px rgba(0,0,0,0.04)' : 'none'};">
              <i class="fa-solid fa-spinner fa-spin mr-1.5 text-sky-500"></i> AI đang suy nghĩ...
            </div>
          </div>
        `;
        messagesContainer.scrollTop = messagesContainer.scrollHeight;

        try {
          let response = null;
          let lastError = null;

          try {
            response = await fetch('/api/v1/chat', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ message: text, history: buildChatHistory(activeSession), scan_id: window.activeScanIdForChat || null })
            });
          } catch (e) {
            lastError = e;
          }

          if (!response || !response.ok) {
            try {
              const res8000 = await fetch('http://localhost:8000/api/v1/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: text, history: buildChatHistory(activeSession), scan_id: window.activeScanIdForChat || null })
              });
              if (res8000.ok) {
                response = res8000;
              }
            } catch (e2) {
              lastError = e2;
            }
          }

          if (!response) {
            throw new Error(lastError ? lastError.message : "Không thể kết nối tới máy chủ Python (cổng 8000)");
          }

          if (!response.ok) {
            const errBody = await response.text();
            throw new Error(`Máy chủ phản hồi mã lỗi HTTP ${response.status}: ${errBody.slice(0, 150)}`);
          }

          const data = await response.json();
          const loadingEl = document.getElementById(loadingId);
          if (loadingEl) loadingEl.remove();

          // Hiển thị câu trả lời của AI và lưu vào phiên
          const formattedReply = (data.reply || '').replace(/\n/g, '<br>').replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
          messagesContainer.innerHTML += `
            <div style="text-align: left;">
              <div style="display: inline-block; background: ${isLight ? '#ffffff' : '#1e293b'}; color: ${isLight ? '#0f172a' : '#f1f5f9'}; border: 1px solid ${isLight ? '#e2e8f0' : '#334155'}; padding: 12px 16px; border-radius: 14px; border-top-left-radius: 2px; max-width: 90%; word-break: break-word; line-height: 1.6; box-shadow: ${isLight ? '0 2px 8px -1px rgba(0,0,0,0.06)' : 'none'};">
                ${formattedReply}
              </div>
            </div>
          `;
          activeSession.messages.push({ sender: 'ai', html: formattedReply, time: Date.now() });
          activeSession.updatedAt = Date.now();
          saveChatSessions();
          messagesContainer.scrollTop = messagesContainer.scrollHeight;
        } catch (err) {
          console.error("Chat error:", err);
          const loadingEl = document.getElementById(loadingId);
          if (loadingEl) loadingEl.remove();
          messagesContainer.innerHTML += `
            <div style="text-align: left;">
              <div style="display: inline-block; background: #fef2f2; color: #dc2626; border: 1px solid #fecaca; padding: 10px 14px; border-radius: 12px; font-size: 12.5px; line-height: 1.4;">
                ⚠️ <strong>Lỗi kết nối:</strong> ${err.message}<br>
                <span style="color: #475569; font-size: 11px;">Mẹo: Hãy chắc chắn bạn đã chạy <code>python run.py</code> và mở bằng: <a href="http://localhost:8000" target="_blank" style="color: #0284c7; text-decoration: underline; font-weight: 600;">http://localhost:8000</a></span>
              </div>
            </div>
          `;
          messagesContainer.scrollTop = messagesContainer.scrollHeight;
        }
      };

      sendBtn.onclick = sendUserMessage;

      // Nhấn Enter để gửi tin nhắn
      inputField.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          sendUserMessage();
        }
      });

      // Lấy tối đa 6 tin nhắn gần nhất (dạng văn bản thuần) gửi kèm để AI hiểu ngữ cảnh
      function buildChatHistory(session) {
        if (!session || !Array.isArray(session.messages)) return [];
        const tmp = document.createElement('div');
        return session.messages.slice(-7, -1).map(m => {
          tmp.innerHTML = m.html || '';
          return { role: m.sender === 'user' ? 'user' : 'ai', text: (tmp.textContent || '').trim().slice(0, 600) };
        }).filter(m => m.text);
      }

      // Tải và khởi tạo toàn bộ các phiên trò chuyện
      initChatSessions();
