(() => {
  const STORAGE_CUSTOM_QUIZZES = "quizhub_custom_quizzes_v1";
  const STORAGE_BEST_SCORES = "quizhub_best_scores_v1";
  const STORAGE_MP_ROOMS = "quizhub_mp_rooms_v1";
  const OPTION_KEYS = ["A", "B", "C", "D"];

  const mpChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("quizhub_mp_channel") : null;

  const state = {
    quizzes: [],
    selectedCategory: "Tất cả",
    searchQuery: "",
    activeQuiz: null,
    sessionQuestions: [],
    currentIndex: 0,
    answers: {}, // { [questionUid]: { selected: 'A', isCorrect: true } }
    reviewFilter: "all",
    timerInterval: null,
    sessionStartTime: 0,
    mp: {
      active: false,
      mode: "host", // 'host' | 'join'
      roomId: "",
      roomName: "Phòng Ôn Tập Brand Marketing",
      quizId: "",
      seed: 0,
      players: ["Người chơi 1", "Người chơi 2"],
      currentPlayerName: "",
      results: [] // [{ playerName, correct, total, percent, elapsedMs, score, finishedAt }]
    }
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  // ---------- Storage Helpers ----------
  function loadCustomQuizzes() {
    try {
      const raw = localStorage.getItem(STORAGE_CUSTOM_QUIZZES);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveCustomQuizzes(list) {
    localStorage.setItem(STORAGE_CUSTOM_QUIZZES, JSON.stringify(list));
  }

  function loadBestScores() {
    try {
      const raw = localStorage.getItem(STORAGE_BEST_SCORES);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function saveBestScore(quizId, percent, correct, total) {
    const scores = loadBestScores();
    const prev = scores[quizId];
    if (!prev || percent >= prev.percent) {
      scores[quizId] = { percent, correct, total, updatedAt: Date.now() };
      localStorage.setItem(STORAGE_BEST_SCORES, JSON.stringify(scores));
    }
  }

  // ---------- Dynamic Script Loader for quizzes/manifest.js ----------
  function loadRegisteredQuizFiles() {
    const files = Array.isArray(window.QUIZ_FILES) ? window.QUIZ_FILES : [];
    return Promise.all(
      files.map(
        (src) =>
          new Promise((resolve) => {
            const script = document.createElement("script");
            script.src = src;
            script.onload = () => resolve(true);
            script.onerror = () => {
              console.warn("Không thể nạp file quiz:", src);
              resolve(false);
            };
            document.head.appendChild(script);
          })
      )
    );
  }

  // ---------- Quiz Normalization ----------
  function normalizeQuiz(raw, isCustom = false) {
    if (!raw || typeof raw !== "object") {
      throw new Error("Dữ liệu bộ quiz không hợp lệ.");
    }
    if (!raw.title || !String(raw.title).trim()) {
      throw new Error("Bộ quiz cần có trường 'title' (tên bộ đề).");
    }
    if (!Array.isArray(raw.questions) || raw.questions.length === 0) {
      throw new Error("Bộ quiz cần có mảng 'questions' chứa ít nhất 1 câu hỏi.");
    }

    const normalizedQuestions = raw.questions.map((q, idx) => {
      if (!q.question || !String(q.question).trim()) {
        throw new Error(`Câu hỏi thứ ${idx + 1} bị thiếu nội dung 'question'.`);
      }
      let optionsObj = {};
      if (Array.isArray(q.options)) {
        q.options.slice(0, 4).forEach((text, i) => {
          optionsObj[OPTION_KEYS[i]] = String(text);
        });
      } else if (q.options && typeof q.options === "object") {
        OPTION_KEYS.forEach((k) => {
          if (q.options[k] !== undefined) {
            optionsObj[k] = String(q.options[k]);
          }
        });
      }

      if (Object.keys(optionsObj).length < 2) {
        throw new Error(`Câu hỏi thứ ${idx + 1} cần ít nhất 2 phương án trả lời.`);
      }

      const answerKey = String(q.answer || "").trim().toUpperCase();
      if (!optionsObj[answerKey]) {
        throw new Error(`Câu hỏi thứ ${idx + 1} có đáp án '${q.answer}' không khớp với các phương án.`);
      }

      return {
        uid: `${raw.id || "quiz"}-${q.id ?? idx + 1}-${idx}`,
        id: q.id ?? idx + 1,
        section: q.section ? String(q.section).trim() : "Tổng hợp",
        question: String(q.question).trim(),
        options: optionsObj,
        answer: answerKey,
        explanation: q.explanation ? String(q.explanation).trim() : "Chưa có giải thích chi tiết."
      };
    });

    return {
      id: raw.id ? String(raw.id) : `custom-${Date.now()}`,
      title: String(raw.title).trim(),
      subtitle: raw.subtitle ? String(raw.subtitle).trim() : "Bộ câu hỏi trắc nghiệm ôn tập",
      category: raw.category ? String(raw.category).trim() : "Khác",
      author: raw.author ? String(raw.author).trim() : isCustom ? "Người dùng thêm" : "Hệ thống",
      isCustom,
      questions: normalizedQuestions
    };
  }

  function refreshQuizList() {
    const builtIn = (window.QUIZ_SETS || []).map((q) => normalizeQuiz(q, false));
    const custom = loadCustomQuizzes().map((q) => normalizeQuiz(q, true));
    state.quizzes = [...builtIn, ...custom];
  }

  // ---------- View Switching ----------
  function showView(viewId) {
    document.querySelectorAll(".view").forEach((el) => el.classList.remove("active"));
    $(viewId).classList.add("active");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // ---------- Library View ----------
  function renderLibrary() {
    const totalQuizzes = state.quizzes.length;
    const totalQuestions = state.quizzes.reduce((sum, q) => sum + q.questions.length, 0);

    $("libraryStats").innerHTML = `
      <div class="hero-stat-card">
        <strong>${totalQuizzes}</strong>
        <span>Bộ câu hỏi</span>
      </div>
      <div class="hero-stat-card">
        <strong>${totalQuestions}</strong>
        <span>Tổng số câu</span>
      </div>
    `;

    // Categories
    const categories = ["Tất cả", ...new Set(state.quizzes.map((q) => q.category))];
    if (!categories.includes(state.selectedCategory)) {
      state.selectedCategory = "Tất cả";
    }

    $("categoryFilterPills").innerHTML = categories
      .map(
        (cat) => `
        <button class="chip ${cat === state.selectedCategory ? "active" : ""}" data-cat="${escapeHtml(cat)}" type="button">
          ${escapeHtml(cat)}
        </button>`
      )
      .join("");

    $("categoryFilterPills").querySelectorAll(".chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.selectedCategory = btn.dataset.cat;
        renderLibrary();
      });
    });

    // Filter quizzes
    const keyword = state.searchQuery.trim().toLowerCase();
    const filtered = state.quizzes.filter((quiz) => {
      const matchCat = state.selectedCategory === "Tất cả" || quiz.category === state.selectedCategory;
      const matchText =
        !keyword ||
        quiz.title.toLowerCase().includes(keyword) ||
        quiz.subtitle.toLowerCase().includes(keyword) ||
        quiz.category.toLowerCase().includes(keyword);
      return matchCat && matchText;
    });

    const bestScores = loadBestScores();

    if (filtered.length === 0) {
      $("quizGrid").innerHTML = `
        <div class="quiz-card" style="grid-column: 1 / -1; text-align: center; padding: 40px;">
          <p class="muted">Không tìm thấy bộ câu hỏi nào phù hợp.</p>
        </div>`;
      return;
    }

    $("quizGrid").innerHTML = filtered
      .map((quiz) => {
        const sectionsCount = new Set(quiz.questions.map((q) => q.section)).size;
        const best = bestScores[quiz.id];
        return `
        <article class="quiz-card">
          <div>
            <div class="quiz-card-top">
              <span class="badge badge-accent">${escapeHtml(quiz.category)}</span>
              ${quiz.isCustom ? `<span class="badge badge-custom">Tự thêm</span>` : ""}
            </div>
            <h3>${escapeHtml(quiz.title)}</h3>
            <p>${escapeHtml(quiz.subtitle)}</p>
          </div>
          <div>
            <div class="quiz-card-meta">
              <span><strong>${quiz.questions.length}</strong> câu hỏi</span>
              <span><strong>${sectionsCount}</strong> học phần</span>
              ${best ? `<span>Cao nhất: <strong class="text-success">${best.percent}%</strong></span>` : ""}
            </div>
            <div class="quiz-card-actions" style="margin-top: 14px;">
              <button class="btn btn-primary btn-full start-setup-btn" data-quiz-id="${escapeHtml(quiz.id)}" type="button">
                Ôn tập ngay →
              </button>
              ${
                quiz.isCustom
                  ? `<button class="btn btn-danger-ghost btn-sm delete-custom-btn" data-quiz-id="${escapeHtml(quiz.id)}" type="button" title="Xóa bộ quiz này">Xóa</button>`
                  : ""
              }
            </div>
          </div>
        </article>`;
      })
      .join("");

    $("quizGrid").querySelectorAll(".start-setup-btn").forEach((btn) => {
      btn.addEventListener("click", () => openSetup(btn.dataset.quizId));
    });

    $("quizGrid").querySelectorAll(".delete-custom-btn").forEach((btn) => {
      btn.addEventListener("click", () => deleteCustomQuiz(btn.dataset.quizId));
    });
  }

  function deleteCustomQuiz(quizId) {
    if (!confirm("Bạn có chắc muốn xóa bộ quiz tự thêm này khỏi trình duyệt?")) return;
    const custom = loadCustomQuizzes().filter((q) => q.id !== quizId);
    saveCustomQuizzes(custom);
    refreshQuizList();
    renderLibrary();
  }

  // ---------- Setup View ----------
  function openSetup(quizId) {
    const quiz = state.quizzes.find((q) => q.id === quizId);
    if (!quiz) return;
    state.activeQuiz = quiz;

    $("setupCategoryBadge").textContent = quiz.category;
    $("setupQuizTitle").textContent = quiz.title;
    $("setupQuizSubtitle").textContent = quiz.subtitle;

    // Group questions by section preserving order
    const sectionMap = new Map();
    quiz.questions.forEach((q) => {
      sectionMap.set(q.section, (sectionMap.get(q.section) || 0) + 1);
    });

    $("sectionChecklist").innerHTML = Array.from(sectionMap.entries())
      .map(
        ([sec, count]) => `
        <label class="section-check-item">
          <span class="section-check-left">
            <input type="checkbox" class="section-checkbox" value="${escapeHtml(sec)}" checked />
            <span>${escapeHtml(sec)}</span>
          </span>
          <span class="badge">${count} câu</span>
        </label>`
      )
      .join("");

    const updateSelectedCount = () => {
      const checked = getSelectedSections();
      const count = quiz.questions.filter((q) => checked.has(q.section)).length;
      $("selectedQuestionCount").textContent = count;
      $("startQuizBtn").disabled = count === 0;
    };

    $("sectionChecklist").querySelectorAll(".section-checkbox").forEach((cb) => {
      cb.addEventListener("change", updateSelectedCount);
    });

    $("selectAllSectionsBtn").onclick = () => {
      $("sectionChecklist").querySelectorAll(".section-checkbox").forEach((cb) => (cb.checked = true));
      updateSelectedCount();
    };

    $("clearAllSectionsBtn").onclick = () => {
      $("sectionChecklist").querySelectorAll(".section-checkbox").forEach((cb) => (cb.checked = false));
      updateSelectedCount();
    };

    updateSelectedCount();
    showView("setupView");
  }

  function getSelectedSections() {
    const set = new Set();
    $("sectionChecklist").querySelectorAll(".section-checkbox:checked").forEach((cb) => {
      set.add(cb.value);
    });
    return set;
  }

  // ---------- Quiz Engine ----------
  function shuffleArray(arr) {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function prepareQuestionWithShuffledOptions(q, shouldShuffleOptions) {
    if (!shouldShuffleOptions) {
      return { ...q, options: { ...q.options } };
    }
    const entries = Object.entries(q.options);
    const shuffled = shuffleArray(entries);
    const newOptions = {};
    let newAnswer = q.answer;
    shuffled.forEach(([oldKey, text], idx) => {
      const newKey = OPTION_KEYS[idx];
      newOptions[newKey] = text;
      if (oldKey === q.answer) {
        newAnswer = newKey;
      }
    });
    return {
      ...q,
      options: newOptions,
      answer: newAnswer
    };
  }

  function startQuizSession(questionsSubset = null) {
    const quiz = state.activeQuiz;
    if (!quiz) return;

    const shuffleQuestions = $("shuffleQuestionsToggle").checked;
    const shuffleOptions = $("shuffleOptionsToggle").checked;

    let baseQuestions = questionsSubset;
    if (!baseQuestions) {
      const selectedSecs = getSelectedSections();
      baseQuestions = quiz.questions.filter((q) => selectedSecs.has(q.section));
    }

    if (shuffleQuestions) {
      baseQuestions = shuffleArray(baseQuestions);
    }

    state.sessionQuestions = baseQuestions.map((q) => prepareQuestionWithShuffledOptions(q, shuffleOptions));
    state.currentIndex = 0;
    state.answers = {};

    startSessionTimer();
    updateMultiplayerQuizBadges();
    showView("quizView");
    renderActiveQuestion();
  }

  function startSessionTimer() {
    stopSessionTimer();
    state.sessionStartTime = Date.now();
    if (state.mp.active) {
      $("liveTimerBadge").classList.remove("hidden");
      $("liveTimerText").textContent = "00:00";
      state.timerInterval = setInterval(() => {
        $("liveTimerText").textContent = formatDuration(Date.now() - state.sessionStartTime);
      }, 1000);
    } else {
      $("liveTimerBadge").classList.add("hidden");
    }
  }

  function stopSessionTimer() {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
  }

  function updateMultiplayerQuizBadges() {
    if (state.mp.active && state.mp.currentPlayerName) {
      $("livePlayerBadge").textContent = `👤 ${state.mp.currentPlayerName}`;
      $("livePlayerBadge").classList.remove("hidden");
    } else {
      $("livePlayerBadge").classList.add("hidden");
    }
  }

  function formatDuration(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const mins = String(Math.floor(totalSec / 60)).padStart(2, "0");
    const secs = String(totalSec % 60).padStart(2, "0");
    return `${mins}:${secs}`;
  }

  function renderActiveQuestion() {
    const total = state.sessionQuestions.length;
    const q = state.sessionQuestions[state.currentIndex];
    const record = state.answers[q.uid];

    // Update live stats
    const answeredEntries = Object.values(state.answers);
    const correctCount = answeredEntries.filter((a) => a.isCorrect).length;
    const wrongCount = answeredEntries.filter((a) => !a.isCorrect).length;

    $("liveCorrectCount").textContent = correctCount;
    $("liveWrongCount").textContent = wrongCount;
    $("liveCurrentNum").textContent = state.currentIndex + 1;
    $("liveTotalNum").textContent = total;
    $("mapAnsweredRatio").textContent = `${answeredEntries.length}/${total}`;

    const progressPercent = Math.round(((state.currentIndex + 1) / total) * 100);
    $("quizProgressBar").style.width = `${progressPercent}%`;

    // Question header
    $("questionSectionTag").textContent = q.section;
    const statusTag = $("questionStatusTag");
    statusTag.className = "status-tag";
    if (!record) {
      statusTag.textContent = "Chưa trả lời";
    } else if (record.isCorrect) {
      statusTag.textContent = "Đã trả lời • Đúng";
      statusTag.classList.add("is-correct");
    } else {
      statusTag.textContent = "Đã trả lời • Sai";
      statusTag.classList.add("is-wrong");
    }

    $("questionText").textContent = `Câu ${state.currentIndex + 1}. ${q.question}`;

    // Options
    $("optionsList").innerHTML = Object.entries(q.options)
      .map(([key, text]) => {
        let cls = "option-btn";
        if (record) {
          if (key === q.answer) {
            cls += " is-correct";
          } else if (key === record.selected && !record.isCorrect) {
            cls += " is-wrong";
          } else {
            cls += " is-dimmed";
          }
        }
        return `
        <button class="${cls}" data-option-key="${key}" type="button" ${record ? "disabled" : ""}>
          <span class="option-key">${key}</span>
          <span>${escapeHtml(text)}</span>
        </button>`;
      })
      .join("");

    if (!record) {
      $("optionsList").querySelectorAll(".option-btn").forEach((btn) => {
        btn.addEventListener("click", () => handleSelectOption(btn.dataset.optionKey));
      });
    }

    // Instant Feedback Box
    const feedbackBox = $("feedbackBox");
    if (record) {
      feedbackBox.classList.remove("hidden", "is-correct", "is-wrong");
      feedbackBox.classList.add(record.isCorrect ? "is-correct" : "is-wrong");
      $("feedbackBadge").textContent = record.isCorrect
        ? "✓ Chính xác! Bạn đã chọn đúng."
        : "✕ Chưa chính xác!";
      $("feedbackAnswerRef").textContent = `Đáp án đúng: ${q.answer}`;
      $("feedbackExplanation").textContent = q.explanation;
    } else {
      feedbackBox.classList.add("hidden");
    }

    // Navigation buttons
    $("prevQuestionBtn").disabled = state.currentIndex === 0;
    const isLast = state.currentIndex === total - 1;
    $("nextQuestionBtn").textContent = isLast ? "Hoàn thành & Xem kết quả →" : "Câu tiếp theo →";

    renderQuestionMap();
  }

  function handleSelectOption(selectedKey) {
    const q = state.sessionQuestions[state.currentIndex];
    if (state.answers[q.uid]) return; // already answered

    const isCorrect = selectedKey === q.answer;
    state.answers[q.uid] = {
      selected: selectedKey,
      isCorrect
    };

    renderActiveQuestion();
  }

  function renderQuestionMap() {
    $("questionMapGrid").innerHTML = state.sessionQuestions
      .map((q, idx) => {
        const record = state.answers[q.uid];
        let cls = "map-item";
        if (idx === state.currentIndex) cls += " is-current";
        if (record) cls += record.isCorrect ? " is-correct" : " is-wrong";
        return `<button class="${cls}" data-jump-idx="${idx}" type="button">${idx + 1}</button>`;
      })
      .join("");

    $("questionMapGrid").querySelectorAll(".map-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.currentIndex = Number(btn.dataset.jumpIdx);
        renderActiveQuestion();
      });
    });
  }

  // ---------- Result View ----------
  function finishQuiz() {
    stopSessionTimer();
    const elapsedMs = Math.max(1000, Date.now() - state.sessionStartTime);
    const total = state.sessionQuestions.length;
    let correct = 0;
    let wrong = 0;
    let skipped = 0;

    const sectionStats = new Map();

    state.sessionQuestions.forEach((q) => {
      if (!sectionStats.has(q.section)) {
        sectionStats.set(q.section, { total: 0, correct: 0 });
      }
      const sec = sectionStats.get(q.section);
      sec.total += 1;

      const rec = state.answers[q.uid];
      if (!rec) {
        skipped += 1;
      } else if (rec.isCorrect) {
        correct += 1;
        sec.correct += 1;
      } else {
        wrong += 1;
      }
    });

    const percent = total > 0 ? Math.round((correct / total) * 100) : 0;
    saveBestScore(state.activeQuiz.id, percent, correct, total);

    // Nếu đang ở chế độ Thi đấu nhiều người -> ghi nhận điểm & chuyển sang Bảng Xếp Hạng
    if (state.mp.active) {
      const elapsedSec = elapsedMs / 1000;
      const speedBonus = correct > 0 ? Math.max(0, Math.round(correct * 20 - elapsedSec * 0.4)) : 0;
      const score = correct * 100 + speedBonus;

      const entry = {
        playerName: state.mp.currentPlayerName,
        correct,
        total,
        percent,
        elapsedMs,
        score,
        finishedAt: Date.now()
      };

      recordMultiplayerResult(entry);
      renderLeaderboard(entry);
      showView("leaderboardView");
      return;
    }

    $("resultPercent").textContent = `${percent}%`;
    const deg = Math.round((percent / 100) * 360);
    $("scoreRing").style.background = `conic-gradient(var(--primary) ${deg}deg, var(--border) ${deg}deg)`;

    $("resultTitle").textContent = state.activeQuiz.title;
    $("resultCorrect").textContent = correct;
    $("resultWrong").textContent = wrong;
    $("resultSkipped").textContent = skipped;

    let msg = "Hãy ôn lại các câu chưa đúng để nắm vững kiến thức hơn nhé.";
    if (percent >= 90) msg = "Xuất sắc! Bạn đã nắm rất chắc toàn bộ kiến thức của bộ đề này.";
    else if (percent >= 70) msg = "Khá tốt! Chỉ còn một vài điểm nhỏ cần củng cố thêm.";
    $("resultMessage").textContent = msg;

    const wrongQuestions = state.sessionQuestions.filter((q) => {
      const rec = state.answers[q.uid];
      return !rec || !rec.isCorrect;
    });
    $("retryWrongBtn").disabled = wrongQuestions.length === 0;
    $("retryWrongBtn").onclick = () => startQuizSession(wrongQuestions);
    $("retryAllBtn").onclick = () => startQuizSession();

    // Section breakdown
    $("sectionBreakdownList").innerHTML = Array.from(sectionStats.entries())
      .map(([secName, s]) => {
        const secPct = Math.round((s.correct / s.total) * 100);
        return `
        <div class="breakdown-row">
          <span>${escapeHtml(secName)}</span>
          <div class="breakdown-bar"><div class="breakdown-bar-fill" style="width:${secPct}%"></div></div>
          <strong class="mono-muted">${s.correct}/${s.total}</strong>
        </div>`;
      })
      .join("");

    state.reviewFilter = "all";
    document.querySelectorAll("[data-review-filter]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.reviewFilter === "all");
    });

    renderReviewList();
    showView("resultView");
  }

  function renderReviewList() {
    const items = state.sessionQuestions
      .map((q, idx) => ({ q, idx, rec: state.answers[q.uid] }))
      .filter(({ rec }) => {
        if (state.reviewFilter === "correct") return rec && rec.isCorrect;
        if (state.reviewFilter === "wrong") return !rec || !rec.isCorrect;
        return true;
      });

    if (items.length === 0) {
      $("reviewList").innerHTML = `<p class="muted">Không có câu hỏi nào trong mục lọc này.</p>`;
      return;
    }

    $("reviewList").innerHTML = items
      .map(({ q, idx, rec }) => {
        const isCorrect = rec && rec.isCorrect;
        const userAnsText = rec ? `${rec.selected}. ${q.options[rec.selected]}` : "Chưa trả lời";
        const correctAnsText = `${q.answer}. ${q.options[q.answer]}`;

        return `
        <article class="review-item ${isCorrect ? "is-correct" : "is-wrong"}">
          <div class="review-item-head">
            <span class="badge">${escapeHtml(q.section)}</span>
            <strong class="${isCorrect ? "text-success" : "text-danger"}">
              ${isCorrect ? "✓ Đúng" : rec ? "✕ Sai" : "• Bỏ qua"}
            </strong>
          </div>
          <p class="review-item-question">Câu ${idx + 1}. ${escapeHtml(q.question)}</p>
          <div class="review-item-answers">
            <div>Bạn chọn: <strong>${escapeHtml(userAnsText)}</strong></div>
            ${!isCorrect ? `<div>Đáp án đúng: <strong class="text-success">${escapeHtml(correctAnsText)}</strong></div>` : ""}
          </div>
          <div class="review-item-explanation">
            <strong>Giải thích:</strong> ${escapeHtml(q.explanation)}
          </div>
        </article>`;
      })
      .join("");
  }

  // ---------- Import / Modals ----------
  const SAMPLE_JSON = {
    title: "Bộ Quiz Mẫu: Digital Marketing Cơ Bản",
    subtitle: "Ví dụ minh họa cấu trúc thêm bộ câu hỏi mới",
    category: "Marketing",
    questions: [
      {
        id: 1,
        section: "Phần I: Tổng quan Digital",
        question: "Chỉ số CTR (Click-Through Rate) trong quảng cáo trực tuyến đo lường điều gì?",
        options: {
          A: "Chi phí trung bình cho 1.000 lượt hiển thị.",
          B: "Tỷ lệ phần trăm số người nhấp vào quảng cáo trên tổng số lượt hiển thị.",
          C: "Tổng doanh thu thu được từ chiến dịch.",
          D: "Số lượng người dùng rời bỏ trang ngay lập tức."
        },
        answer: "B",
        explanation: "CTR = (Số lượt nhấp / Số lượt hiển thị) × 100%, phản ánh mức độ hấp dẫn của mẫu quảng cáo."
      },
      {
        id: 2,
        section: "Phần I: Tổng quan Digital",
        question: "SEO là viết tắt của cụm từ nào?",
        options: {
          A: "Search Engine Optimization",
          B: "Social Engagement Operation",
          C: "Sales Efficiency Output",
          D: "System Event Organizer"
        },
        answer: "A",
        explanation: "SEO (Tối ưu hóa công cụ tìm kiếm) giúp website đạt thứ hạng tự nhiên cao hơn trên Google."
      }
    ]
  };

  function openModal(id) {
    $(id).classList.remove("hidden");
  }

  function closeModal(id) {
    $(id).classList.add("hidden");
  }

  function handleConfirmImport() {
    const errorBox = $("importErrorBox");
    errorBox.classList.add("hidden");

    try {
      const parsed = JSON.parse($("importJsonTextarea").value);
      const normalized = normalizeQuiz(parsed, true);
      const customList = loadCustomQuizzes();
      customList.push({
        id: normalized.id,
        title: normalized.title,
        subtitle: normalized.subtitle,
        category: normalized.category,
        author: normalized.author,
        questions: normalized.questions
      });
      saveCustomQuizzes(customList);
      refreshQuizList();
      renderLibrary();
      closeModal("importModal");
      $("importJsonTextarea").value = "";
    } catch (err) {
      errorBox.textContent = err.message || "JSON không hợp lệ. Vui lòng kiểm tra lại cú pháp.";
      errorBox.classList.remove("hidden");
    }
  }

  // ---------- Multiplayer & Leaderboard ----------
  function encodeShareCode(prefix, obj) {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    let binary = "";
    bytes.forEach((b) => (binary += String.fromCharCode(b)));
    return `${prefix}-${btoa(binary)}`;
  }

  function decodeShareCode(codeStr, expectedPrefix) {
    const trimmed = String(codeStr || "").trim();
    if (!trimmed.startsWith(`${expectedPrefix}-`)) {
      throw new Error(`Mã không đúng định dạng (cần bắt đầu bằng ${expectedPrefix}-).`);
    }
    const b64 = trimmed.slice(expectedPrefix.length + 1);
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const json = new TextDecoder().decode(bytes);
    return JSON.parse(json);
  }

  function loadAllMpRooms() {
    try {
      const raw = localStorage.getItem(STORAGE_MP_ROOMS);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function saveMpRoomState() {
    if (!state.mp.roomId) return;
    const rooms = loadAllMpRooms();
    rooms[state.mp.roomId] = {
      roomId: state.mp.roomId,
      roomName: state.mp.roomName,
      quizId: state.mp.quizId,
      seed: state.mp.seed,
      players: state.mp.players,
      results: state.mp.results,
      updatedAt: Date.now()
    };
    localStorage.setItem(STORAGE_MP_ROOMS, JSON.stringify(rooms));
  }

  function syncRoomFromStorage(roomId) {
    const rooms = loadAllMpRooms();
    if (rooms[roomId]) {
      state.mp.results = rooms[roomId].results || [];
    }
  }

  function recordMultiplayerResult(entry) {
    syncRoomFromStorage(state.mp.roomId);
    const existingIdx = state.mp.results.findIndex(
      (r) => r.playerName.toLowerCase() === entry.playerName.toLowerCase()
    );
    if (existingIdx >= 0) {
      state.mp.results[existingIdx] = entry;
    } else {
      state.mp.results.push(entry);
    }
    saveMpRoomState();
    if (mpChannel) {
      mpChannel.postMessage({ type: "MP_RESULT_ADDED", roomId: state.mp.roomId, entry });
    }
  }

  function openMultiplayerLobby(preselectedQuizId = null) {
    state.mp.active = false;
    stopSessionTimer();

    if (!state.mp.roomId) {
      state.mp.roomId = `ROOM-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
      state.mp.seed = Math.floor(Math.random() * 100000);
    }

    const select = $("mpQuizSelect");
    select.innerHTML = state.quizzes
      .map((q) => `<option value="${escapeHtml(q.id)}">${escapeHtml(q.title)} (${q.questions.length} câu)</option>`)
      .join("");

    if (preselectedQuizId && state.quizzes.some((q) => q.id === preselectedQuizId)) {
      state.mp.quizId = preselectedQuizId;
    } else if (!state.mp.quizId || !state.quizzes.some((q) => q.id === state.mp.quizId)) {
      state.mp.quizId = state.quizzes[0]?.id || "";
    }
    select.value = state.mp.quizId;
    $("mpRoomNameInput").value = state.mp.roomName;

    renderMpPlayers();
    updateMpShareCode();
    showView("multiplayerView");
  }

  function renderMpPlayers() {
    syncRoomFromStorage(state.mp.roomId);
    const doneNames = new Set(state.mp.results.map((r) => r.playerName.toLowerCase()));

    $("mpPlayerCountBadge").textContent = `${state.mp.players.length} người`;
    $("mpPlayerChips").innerHTML = state.mp.players
      .map((name, idx) => {
        const isDone = doneNames.has(name.toLowerCase());
        return `
        <span class="player-chip ${isDone ? "is-done" : ""}">
          ${isDone ? "✓ " : ""}${escapeHtml(name)}
          <button type="button" data-remove-player="${idx}" title="Xóa">✕</button>
        </span>`;
      })
      .join("");

    $("mpPlayerChips").querySelectorAll("[data-remove-player]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.removePlayer);
        state.mp.players.splice(idx, 1);
        saveMpRoomState();
        renderMpPlayers();
      });
    });

    const nextPlayer = getNextUnfinishedPlayer();
    $("startMpTurnBtn").disabled = state.mp.players.length === 0;
    $("startMpTurnBtn").textContent = nextPlayer
      ? `Bắt đầu lượt của ${nextPlayer} →`
      : "Tất cả đã thi • Xem bảng xếp hạng →";
  }

  function getNextUnfinishedPlayer() {
    const doneSet = new Set(state.mp.results.map((r) => r.playerName.toLowerCase()));
    return state.mp.players.find((p) => !doneSet.has(p.toLowerCase())) || null;
  }

  function updateMpShareCode() {
    const payload = {
      roomId: state.mp.roomId,
      roomName: $("mpRoomNameInput").value.trim() || "Phòng thi QuizHub",
      quizId: $("mpQuizSelect").value,
      seed: state.mp.seed
    };
    $("mpRoomCodeOutput").value = encodeShareCode("QH", payload);
  }

  function startMpTurnForPlayer(playerName) {
    const quiz = state.quizzes.find((q) => q.id === state.mp.quizId);
    if (!quiz) return;
    state.activeQuiz = quiz;
    state.mp.active = true;
    state.mp.mode = "host";
    state.mp.currentPlayerName = playerName;
    saveMpRoomState();
    startQuizSession([...quiz.questions]);
  }

  function renderLeaderboard(myRemoteEntry = null) {
    syncRoomFromStorage(state.mp.roomId);
    $("lbRoomTitle").textContent = state.mp.roomName || "Phòng thi";
    const quiz = state.quizzes.find((q) => q.id === state.mp.quizId);
    $("lbQuizSubtitle").textContent = quiz ? `${quiz.title} • ${quiz.questions.length} câu hỏi` : "";

    // Remote share box
    if (state.mp.mode === "join" && myRemoteEntry) {
      $("lbMyResultCodeBox").classList.remove("hidden");
      $("lbMyResultCodeInput").value = encodeShareCode("QR", {
        roomId: state.mp.roomId,
        entry: myRemoteEntry
      });
    } else {
      $("lbMyResultCodeBox").classList.add("hidden");
    }

    // Next turn button (for Host)
    const nextPlayer = state.mp.mode === "host" ? getNextUnfinishedPlayer() : null;
    if (nextPlayer) {
      $("lbNextTurnBtn").classList.remove("hidden");
      $("lbNextTurnBtn").textContent = `Lượt tiếp theo: ${nextPlayer} →`;
      $("lbNextTurnBtn").onclick = () => startMpTurnForPlayer(nextPlayer);
    } else {
      $("lbNextTurnBtn").classList.add("hidden");
    }

    // Sort results: Score DESC -> Correct DESC -> ElapsedMs ASC
    const sorted = [...state.mp.results].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.correct !== a.correct) return b.correct - a.correct;
      return a.elapsedMs - b.elapsedMs;
    });

    if (sorted.length === 0) {
      $("lbPodium").innerHTML = "";
      $("lbTableBody").innerHTML = `<tr><td colspan="6" class="muted" style="text-align:center; padding: 24px;">Chưa có người chơi nào hoàn thành bài thi.</td></tr>`;
      return;
    }

    const medals = ["🥇", "🥈", "🥉"];
    $("lbPodium").innerHTML = sorted
      .slice(0, 3)
      .map(
        (r, i) => `
      <div class="podium-card rank-${i + 1}">
        <div class="podium-medal">${medals[i]}</div>
        <div class="podium-name">${escapeHtml(r.playerName)}</div>
        <div class="podium-score">${r.score} điểm</div>
        <div class="podium-meta">${r.correct}/${r.total} câu đúng • ${formatDuration(r.elapsedMs)}</div>
      </div>`
      )
      .join("");

    $("lbTableBody").innerHTML = sorted
      .map(
        (r, i) => `
      <tr>
        <td><span class="lb-rank-badge ${i < 3 ? `lb-rank-${i + 1}` : ""}">${i + 1}</span></td>
        <td><strong>${escapeHtml(r.playerName)}</strong></td>
        <td>${r.correct}/${r.total}</td>
        <td>${r.percent}%</td>
        <td class="mono-muted">${formatDuration(r.elapsedMs)}</td>
        <td><strong class="text-success">${r.score}</strong></td>
      </tr>`
      )
      .join("");
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // ---------- Event Bindings ----------
  function bindEvents() {
    $("brandHomeBtn").addEventListener("click", () => {
      state.mp.active = false;
      stopSessionTimer();
      renderLibrary();
      showView("libraryView");
    });

    $("searchQuizInput").addEventListener("input", (e) => {
      state.searchQuery = e.target.value;
      renderLibrary();
    });

    $("backToLibraryFromSetup").addEventListener("click", () => showView("libraryView"));
    $("startQuizBtn").addEventListener("click", () => {
      state.mp.active = false;
      startQuizSession();
    });

    $("startMultiplayerFromSetupBtn").addEventListener("click", () => {
      openMultiplayerLobby(state.activeQuiz?.id);
    });

    $("openMultiplayerBtn").addEventListener("click", () => {
      openMultiplayerLobby();
    });

    $("backToLibraryFromMp").addEventListener("click", () => showView("libraryView"));
    $("backToMpFromLeaderboard").addEventListener("click", () => {
      renderMpPlayers();
      showView("multiplayerView");
    });

    // Multiplayer Lobby Tabs
    document.querySelectorAll("[data-mp-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-mp-tab]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        const isHost = btn.dataset.mpTab === "host";
        $("mpHostPanel").classList.toggle("hidden", !isHost);
        $("mpJoinPanel").classList.toggle("hidden", isHost);
      });
    });

    $("mpRoomNameInput").addEventListener("input", () => {
      state.mp.roomName = $("mpRoomNameInput").value.trim() || "Phòng thi QuizHub";
      updateMpShareCode();
    });

    $("mpQuizSelect").addEventListener("change", () => {
      state.mp.quizId = $("mpQuizSelect").value;
      updateMpShareCode();
    });

    $("mpAddPlayerBtn").addEventListener("click", () => {
      const name = $("mpNewPlayerInput").value.trim();
      if (!name) return;
      if (!state.mp.players.some((p) => p.toLowerCase() === name.toLowerCase())) {
        state.mp.players.push(name);
      }
      $("mpNewPlayerInput").value = "";
      saveMpRoomState();
      renderMpPlayers();
    });

    $("mpNewPlayerInput").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        $("mpAddPlayerBtn").click();
      }
    });

    $("copyRoomCodeBtn").addEventListener("click", () => {
      navigator.clipboard?.writeText($("mpRoomCodeOutput").value);
      $("copyRoomCodeBtn").textContent = "Đã sao chép ✓";
      setTimeout(() => ($("copyRoomCodeBtn").textContent = "Sao chép mã"), 1800);
    });

    $("startMpTurnBtn").addEventListener("click", () => {
      const nextPlayer = getNextUnfinishedPlayer();
      if (nextPlayer) {
        startMpTurnForPlayer(nextPlayer);
      } else {
        state.mp.mode = "host";
        renderLeaderboard();
        showView("leaderboardView");
      }
    });

    $("openLeaderboardDirectlyBtn").addEventListener("click", () => {
      state.mp.mode = "host";
      renderLeaderboard();
      showView("leaderboardView");
    });

    $("joinByCodeBtn").addEventListener("click", () => {
      const errBox = $("mpJoinErrorBox");
      errBox.classList.add("hidden");
      try {
        const name = $("mpJoinNameInput").value.trim();
        if (!name) throw new Error("Vui lòng nhập tên của bạn.");
        const decoded = decodeShareCode($("mpJoinCodeInput").value, "QH");
        const quiz = state.quizzes.find((q) => q.id === decoded.quizId);
        if (!quiz) throw new Error("Không tìm thấy bộ đề tương ứng trên máy này.");

        state.mp.active = true;
        state.mp.mode = "join";
        state.mp.roomId = decoded.roomId;
        state.mp.roomName = decoded.roomName || "Phòng thi";
        state.mp.quizId = decoded.quizId;
        state.mp.seed = decoded.seed || 1;
        state.mp.currentPlayerName = name;
        state.activeQuiz = quiz;
        startQuizSession([...quiz.questions]);
      } catch (err) {
        errBox.textContent = err.message || "Mã phòng thi không hợp lệ.";
        errBox.classList.remove("hidden");
      }
    });

    $("copyMyResultCodeBtn").addEventListener("click", () => {
      navigator.clipboard?.writeText($("lbMyResultCodeInput").value);
      $("copyMyResultCodeBtn").textContent = "Đã sao chép ✓";
      setTimeout(() => ($("copyMyResultCodeBtn").textContent = "Sao chép kết quả"), 1800);
    });

    $("lbImportResultBtn").addEventListener("click", () => {
      const errBox = $("lbImportError");
      errBox.classList.add("hidden");
      try {
        const decoded = decodeShareCode($("lbImportResultInput").value, "QR");
        if (!decoded.entry || !decoded.entry.playerName) {
          throw new Error("Mã kết quả không hợp lệ.");
        }
        recordMultiplayerResult(decoded.entry);
        $("lbImportResultInput").value = "";
        renderLeaderboard();
      } catch (err) {
        errBox.textContent = err.message || "Không thể đọc mã kết quả.";
        errBox.classList.remove("hidden");
      }
    });

    $("lbResetRoomBtn").addEventListener("click", () => {
      if (!confirm("Xóa toàn bộ điểm của phòng thi này để chơi lại từ đầu?")) return;
      state.mp.results = [];
      saveMpRoomState();
      renderLeaderboard();
    });

    if (mpChannel) {
      mpChannel.addEventListener("message", (ev) => {
        if (ev.data?.type === "MP_RESULT_ADDED" && ev.data.roomId === state.mp.roomId) {
          if ($("leaderboardView").classList.contains("active")) {
            renderLeaderboard();
          } else if ($("multiplayerView").classList.contains("active")) {
            renderMpPlayers();
          }
        }
      });
    }

    $("exitQuizBtn").addEventListener("click", () => {
      if (Object.keys(state.answers).length > 0) {
        if (!confirm("Bạn đang làm dở bài, bạn có muốn thoát không?")) return;
      }
      stopSessionTimer();
      const wasMp = state.mp.active;
      state.mp.active = false;
      showView(wasMp ? "multiplayerView" : "libraryView");
    });

    $("prevQuestionBtn").addEventListener("click", () => {
      if (state.currentIndex > 0) {
        state.currentIndex -= 1;
        renderActiveQuestion();
      }
    });

    $("nextQuestionBtn").addEventListener("click", () => {
      if (state.currentIndex < state.sessionQuestions.length - 1) {
        state.currentIndex += 1;
        renderActiveQuestion();
      } else {
        finishQuiz();
      }
    });

    $("finishEarlyBtn").addEventListener("click", () => {
      const unanswered = state.sessionQuestions.length - Object.keys(state.answers).length;
      if (unanswered > 0) {
        if (!confirm(`Còn ${unanswered} câu chưa trả lời. Bạn vẫn muốn nộp bài và xem tổng kết?`)) return;
      }
      finishQuiz();
    });

    $("backToLibraryFromResult").addEventListener("click", () => {
      renderLibrary();
      showView("libraryView");
    });

    document.querySelectorAll("[data-review-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.reviewFilter = btn.dataset.reviewFilter;
        document.querySelectorAll("[data-review-filter]").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        renderReviewList();
      });
    });

    // Modals
    $("openImportBtn").addEventListener("click", () => {
      $("importErrorBox").classList.add("hidden");
      openModal("importModal");
    });
    $("openGuideBtn").addEventListener("click", () => openModal("guideModal"));

    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });

    document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
      backdrop.addEventListener("click", (e) => {
        if (e.target === backdrop) backdrop.classList.add("hidden");
      });
    });

    $("fillSampleJsonBtn").addEventListener("click", () => {
      $("importJsonTextarea").value = JSON.stringify(SAMPLE_JSON, null, 2);
      $("importErrorBox").classList.add("hidden");
    });

    $("downloadTemplateBtn").addEventListener("click", () => {
      const blob = new Blob([JSON.stringify(SAMPLE_JSON, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "quiz-template.json";
      a.click();
      URL.revokeObjectURL(url);
    });

    $("importFileInput").addEventListener("change", (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        $("importJsonTextarea").value = String(reader.result || "");
        $("importErrorBox").classList.add("hidden");
      };
      reader.readAsText(file, "UTF-8");
      e.target.value = "";
    });

    $("confirmImportBtn").addEventListener("click", handleConfirmImport);

    // Keyboard shortcuts in active quiz
    document.addEventListener("keydown", (e) => {
      if (!$("quizView").classList.contains("active")) return;
      if (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA") return;

      const key = e.key.toUpperCase();
      if (["A", "B", "C", "D"].includes(key)) {
        const q = state.sessionQuestions[state.currentIndex];
        if (q && q.options[key] && !state.answers[q.uid]) {
          handleSelectOption(key);
        }
      } else if (e.key === "ArrowRight") {
        $("nextQuestionBtn").click();
      } else if (e.key === "ArrowLeft") {
        $("prevQuestionBtn").click();
      }
    });
  }

  // ---------- Init ----------
  async function init() {
    await loadRegisteredQuizFiles();
    refreshQuizList();
    bindEvents();
    renderLibrary();
  }

  init();
})();
