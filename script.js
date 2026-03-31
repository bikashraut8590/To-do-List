(() => {
  const hasTodoPage =
    document.querySelector(".todo-input") &&
    document.querySelector(".todo-list");
  if (!hasTodoPage) {
    return;
  }

  const LEGACY_STORAGE_KEY = "personalPlannerTodos";
  const DB_NAME = "personalPlannerDB";
  const DB_VERSION = 1;
  const TASK_STORE = "tasks";
  const SETTINGS_STORE = "settings";
  const DEFAULT_REMINDER_MINUTES = 30;
  const todoInput = document.querySelector(".todo-input");
  const notesInput = document.querySelector(".todo-notes-input");
  const categoryInput = document.querySelector(".category-input");
  const priorityInput = document.querySelector(".priority-input");
  const statusInput = document.querySelector(".status-input");
  const timeInput = document.querySelector(".time-input");
  const dateInput = document.querySelector(".date-input");
  const addBtn = document.querySelector(".add-btn");
  const cancelEditBtn = document.querySelector(".cancel-edit-btn");
  const notificationsToggle = document.querySelector(".notifications-toggle");
  const notificationStatus = document.querySelector(".notification-status");
  const todoList = document.querySelector(".todo-list");
  const taskBoard = document.querySelector(".task-board");
  const totalCount = document.querySelector(".total-count");
  const completedCount = document.querySelector(".completed-count");
  const pendingCount = document.querySelector(".pending-count");
  const clearBtn = document.querySelector(".clear-btn");
  const resetAllBtn = document.querySelector(".reset-all-btn");
  const completedHistoryBtn = document.querySelector(".completed-history-btn");
  const historyPanel = document.querySelector(".history-panel");
  const historyList = document.querySelector(".history-list");
  const historyCount = document.querySelector(".history-count");
  const todayCount = document.querySelector(".today-count");
  const openCount = document.querySelector(".open-count");
  const doneCount = document.querySelector(".done-count");
  const completionRate = document.querySelector(".completion-rate");
  const dailyFocus = document.querySelector(".daily-focus");
  const nextDeadline = document.querySelector(".next-deadline");
  const filterButtons = document.querySelectorAll(".filter-btn");
  const focusFilterButtons = document.querySelectorAll("[data-focus-filter]");
  const dateShortcutButtons = document.querySelectorAll(".shortcut-btn");
  const searchInput = document.querySelector(".search-input");
  const themeToggle = document.querySelector(".theme-toggle");
  const mobileMenu = document.querySelector(".mobile-menu");
  const navLinks = document.querySelector(".nav-links");
  const CATEGORY_CLASS_MAP = {
    Personal: "category-personal",
    Work: "category-work",
    Health: "category-health",
    Errands: "category-errands",
    Finance: "category-finance",
  };

  const todayKey = new Date().toISOString().split("T")[0];
  let db;
  let todos = [];
  let activeFilter = "all";
  let searchTerm = "";
  let editingTodoId = null;
  let showCompletedHistory = false;
  let reminderTimer;
  let notificationLog = {};
  let notificationsEnabled = false;
  let isDarkMode = false;

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const database = event.target.result;
        if (!database.objectStoreNames.contains(TASK_STORE)) {
          database.createObjectStore(TASK_STORE, { keyPath: "id" });
        }

        if (!database.objectStoreNames.contains(SETTINGS_STORE)) {
          database.createObjectStore(SETTINGS_STORE, { keyPath: "key" });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  function runStore(storeName, mode, action) {
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const store = transaction.objectStore(storeName);
      const result = action(store, transaction);

      transaction.oncomplete = async () => {
        resolve(await result);
      };
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  function requestToPromise(request) {
    return new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function getAllTodosFromDb() {
    return runStore(TASK_STORE, "readonly", (store) =>
      requestToPromise(store.getAll()),
    );
  }

  async function putTodo(todo) {
    await runStore(TASK_STORE, "readwrite", (store) => store.put(todo));
  }

  async function deleteTodoFromDb(todoId) {
    await runStore(TASK_STORE, "readwrite", (store) => store.delete(todoId));
  }

  async function clearCompletedFromDb() {
    const completedTodos = todos.filter((todo) => todo.completed);
    await runStore(TASK_STORE, "readwrite", (store) => {
      completedTodos.forEach((todo) =>
        store.put({
          ...todo,
          archived: true,
        }),
      );
    });
  }

  async function clearAllTodosFromDb() {
    await runStore(TASK_STORE, "readwrite", (store) => store.clear());
  }

  async function getSetting(key, fallbackValue) {
    const result = await runStore(SETTINGS_STORE, "readonly", (store) =>
      requestToPromise(store.get(key)),
    );
    return result ? result.value : fallbackValue;
  }

  async function setSetting(key, value) {
    await runStore(SETTINGS_STORE, "readwrite", (store) =>
      store.put({ key, value }),
    );
  }

  async function migrateLegacyTodos() {
    const existingTodos = await getAllTodosFromDb();
    if (existingTodos.length > 0) {
      return;
    }

    let legacyTodos = [];
    try {
      const saved = localStorage.getItem(LEGACY_STORAGE_KEY);
      legacyTodos = saved ? JSON.parse(saved) : [];
    } catch (error) {
      legacyTodos = [];
    }

    await runStore(TASK_STORE, "readwrite", (store) => {
      legacyTodos.forEach((todo) =>
        store.put({
          status: "planned",
          dueTime: "",
          ...todo,
        }),
      );
    });

    localStorage.removeItem(LEGACY_STORAGE_KEY);
  }

  async function removeDemoTodos() {
    const demoTexts = new Set([
      "Pay electricity bill",
      "Call mom in the evening",
      "Prep tomorrow meeting notes",
    ]);

    const storedTodos = await getAllTodosFromDb();
    const demoTodoIds = storedTodos
      .filter((todo) => demoTexts.has(todo.text))
      .map((todo) => todo.id);

    if (demoTodoIds.length === 0) {
      return;
    }

    await runStore(TASK_STORE, "readwrite", (store) => {
      demoTodoIds.forEach((id) => store.delete(id));
    });
  }

  function formatDate(dateString) {
    if (!dateString) {
      return "No due date";
    }

    const [year, month, day] = dateString.split("-").map(Number);
    const localDate = new Date(year, month - 1, day);
    return localDate.toLocaleDateString(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  }

  function formatTime(timeString) {
    if (!timeString) {
      return "Any time";
    }

    const [hours, minutes] = timeString.split(":").map(Number);
    const localDate = new Date();
    localDate.setHours(hours, minutes, 0, 0);
    return localDate.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function formatStatus(status) {
    const statusMap = {
      planned: "Planned",
      "in-progress": "In progress",
      waiting: "Waiting",
    };
    return statusMap[status] || "Planned";
  }

  function getDateKeyFromOffset(offsetDays) {
    const targetDate = new Date();
    targetDate.setHours(12, 0, 0, 0);
    targetDate.setDate(targetDate.getDate() + offsetDays);
    return targetDate.toISOString().split("T")[0];
  }

  function getWeekendKey() {
    const targetDate = new Date();
    targetDate.setHours(12, 0, 0, 0);
    const day = targetDate.getDay();
    const daysUntilSaturday = day === 6 ? 0 : (6 - day + 7) % 7;
    targetDate.setDate(targetDate.getDate() + daysUntilSaturday);
    return targetDate.toISOString().split("T")[0];
  }

  function buildDueDateTime(todo) {
    if (!todo.dueDate) {
      return null;
    }

    const [year, month, day] = todo.dueDate.split("-").map(Number);
    const dueDateTime = new Date(year, month - 1, day);
    if (todo.dueTime) {
      const [hours, minutes] = todo.dueTime.split(":").map(Number);
      dueDateTime.setHours(hours, minutes, 0, 0);
    } else {
      dueDateTime.setHours(9, 0, 0, 0);
    }

    return dueDateTime;
  }

  function isOverdue(todo) {
    const dueDateTime = buildDueDateTime(todo);
    return Boolean(dueDateTime) && !todo.completed && dueDateTime < new Date();
  }

  function isDueToday(todo) {
    return todo.dueDate === todayKey;
  }

  function getOverdueLabel(todo) {
    const dueDateTime = buildDueDateTime(todo);
    if (!dueDateTime || todo.completed) {
      return "";
    }

    const diffMs = Date.now() - dueDateTime.getTime();
    if (diffMs <= 0) {
      return "";
    }

    const dayMs = 24 * 60 * 60 * 1000;
    const overdueDays = Math.max(1, Math.floor(diffMs / dayMs));
    return `Overdue by ${overdueDays} day${overdueDays === 1 ? "" : "s"}`;
  }

  function escapeHtml(value = "") {
    return value
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#39;");
  }

  function getCategoryClass(category) {
    return CATEGORY_CLASS_MAP[category] || "category-personal";
  }

  function matchesFilter(todo) {
    if (todo.archived && activeFilter !== "completed") {
      return false;
    }

    if (activeFilter === "today") {
      return isDueToday(todo);
    }

    if (activeFilter === "open") {
      return !todo.completed;
    }

    if (activeFilter === "completed") {
      return todo.completed;
    }

    if (activeFilter === "high") {
      return todo.priority === "high";
    }

    if (activeFilter === "overdue") {
      return isOverdue(todo);
    }

    return true;
  }

  function matchesSearch(todo) {
    if (!searchTerm) {
      return true;
    }

    const haystack = [
      todo.text,
      todo.notes,
      todo.category,
      todo.priority,
      todo.status,
      todo.dueDate,
      todo.dueTime,
    ]
      .join(" ")
      .toLowerCase();

    return haystack.includes(searchTerm);
  }

  function getVisibleTodos() {
    return todos.filter((todo) => matchesFilter(todo) && matchesSearch(todo));
  }

  function sortTodos(list) {
    return [...list].sort((a, b) => {
      if (a.completed !== b.completed) {
        return Number(a.completed) - Number(b.completed);
      }

      const statusRank = { "in-progress": 0, planned: 1, waiting: 2 };
      if (statusRank[a.status] !== statusRank[b.status]) {
        return statusRank[a.status] - statusRank[b.status];
      }

      const priorityRank = { high: 0, medium: 1, low: 2 };
      if (priorityRank[a.priority] !== priorityRank[b.priority]) {
        return priorityRank[a.priority] - priorityRank[b.priority];
      }

      const aDueDateTime = buildDueDateTime(a);
      const bDueDateTime = buildDueDateTime(b);

      if (!aDueDateTime && !bDueDateTime) {
        return new Date(b.createdAt) - new Date(a.createdAt);
      }

      if (!aDueDateTime) {
        return 1;
      }

      if (!bDueDateTime) {
        return -1;
      }

      return aDueDateTime - bDueDateTime;
    });
  }

  function updateSummary() {
    const completed = todos.filter((todo) => todo.completed).length;
    const pending = todos.filter(
      (todo) => !todo.completed && !todo.archived,
    ).length;
    const dueToday = todos.filter(
      (todo) => !todo.completed && !todo.archived && isDueToday(todo),
    ).length;
    const rate = todos.length
      ? Math.round((completed / todos.length) * 100)
      : 0;
    const topFocus = sortTodos(
      todos.filter(
        (todo) => !todo.completed && !todo.archived && isDueToday(todo),
      ),
    )[0];
    const nearestOverdue = sortTodos(
      todos.filter(
        (todo) => !todo.completed && !todo.archived && isOverdue(todo),
      ),
    )[0];

    totalCount.textContent = `Total: ${todos.length}`;
    completedCount.textContent = `Completed: ${completed}`;
    pendingCount.textContent = `Pending: ${pending}`;
    todayCount.textContent = dueToday;
    openCount.textContent = pending;
    doneCount.textContent = completed;
    completionRate.textContent = `${rate}%`;
    clearBtn.disabled = !todos.some((todo) => todo.completed && !todo.archived);
    dailyFocus.textContent = topFocus
      ? `${topFocus.text}${topFocus.dueTime ? ` - ${formatTime(topFocus.dueTime)}` : ""}`
      : "0 tasks due today";
    nextDeadline.textContent = nearestOverdue
      ? `${nearestOverdue.text}${nearestOverdue.dueDate ? ` - ${formatDate(nearestOverdue.dueDate)}` : ""}${nearestOverdue.dueTime ? `, ${formatTime(nearestOverdue.dueTime)}` : ""}`
      : "0 overdue items";
  }

  function setActiveFilter(
    filterName,
    { clearSearch = false, scrollToBoard = false } = {},
  ) {
    if (clearSearch) {
      searchTerm = "";
      searchInput.value = "";
    }

    activeFilter = filterName;
    filterButtons.forEach((button) => {
      button.classList.toggle("active", button.dataset.filter === filterName);
    });
    renderTodos();

    if (scrollToBoard) {
      taskBoard.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  function createEmptyState() {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const message = searchTerm
      ? "No tasks match your search yet. Try another word or clear the search."
      : activeFilter === "today"
        ? "No tasks due today yet. Add your first task for today to get started."
        : activeFilter === "completed"
          ? "No completed tasks yet. Finish one task and it will show up here."
          : activeFilter === "overdue"
            ? "Nothing is overdue right now. You're on track."
            : "Add your first task to get started with today, home, work, or errands.";
    empty.textContent = message;
    return empty;
  }

  function renderCompletedHistory() {
    const completedTodos = [...todos.filter((todo) => todo.completed)].sort(
      (a, b) =>
        new Date(b.completedAt || b.createdAt) -
        new Date(a.completedAt || a.createdAt),
    );

    historyList.innerHTML = "";
    historyCount.textContent = `${completedTodos.length} saved`;
    completedHistoryBtn.textContent = showCompletedHistory
      ? "Hide history"
      : "Show history";
    historyPanel.classList.toggle("hidden", !showCompletedHistory);

    if (!showCompletedHistory) {
      return;
    }

    if (completedTodos.length === 0) {
      historyCount.textContent = "0 saved";
      const emptyItem = document.createElement("li");
      emptyItem.className = "history-empty";
      emptyItem.textContent = "No completed tasks yet.";
      historyList.appendChild(emptyItem);
      return;
    }

    completedTodos.forEach((todo) => {
      const item = document.createElement("li");
      item.className = "history-item";
      item.innerHTML = `
            <strong>${escapeHtml(todo.text)}</strong>
            <span>Done ${formatDate((todo.completedAt || todo.createdAt).split("T")[0])}${todo.dueDate ? ` · Due ${formatDate(todo.dueDate)}` : ""}</span>
          `;
      historyList.appendChild(item);
    });
  }

  function getNotificationPermissionText() {
    if (!("Notification" in window)) {
      return "This browser does not support notifications.";
    }

    if (Notification.permission === "denied") {
      return "Notifications are blocked in this browser settings.";
    }

    if (!notificationsEnabled) {
      return "Notifications are currently off.";
    }

    if (Notification.permission === "granted") {
      return "Notifications are on for due-soon reminders while this page is open.";
    }

    return "Turn notifications on to allow browser reminders.";
  }

  function updateNotificationStatus() {
    notificationStatus.textContent = getNotificationPermissionText();
    notificationsToggle.disabled =
      !("Notification" in window) || Notification.permission === "denied";
    notificationsToggle.checked =
      notificationsEnabled && Notification.permission === "granted";
  }

  function resetForm() {
    editingTodoId = null;
    todoInput.value = "";
    notesInput.value = "";
    categoryInput.value = "Personal";
    priorityInput.value = "medium";
    statusInput.value = "planned";
    timeInput.value = "";
    dateInput.value = "";
    addBtn.textContent = "Save task";
    cancelEditBtn.classList.add("hidden");
    todoInput.focus();
  }

  function fillFormForEdit(todo) {
    editingTodoId = todo.id;
    todoInput.value = todo.text;
    notesInput.value = todo.notes || "";
    categoryInput.value = todo.category;
    priorityInput.value = todo.priority;
    statusInput.value = todo.status || "planned";
    timeInput.value = todo.dueTime || "";
    dateInput.value = todo.dueDate || "";
    addBtn.textContent = "Update task";
    cancelEditBtn.classList.remove("hidden");
    todoInput.focus();
  }

  async function refreshTodos() {
    todos = await getAllTodosFromDb();
    renderTodos();
  }

  async function resetAllTasks() {
    const shouldReset = window.confirm(
      "Delete all saved tasks from this browser and start fresh?",
    );
    if (!shouldReset) {
      return;
    }

    await clearAllTodosFromDb();
    resetForm();
    searchTerm = "";
    searchInput.value = "";
    setActiveFilter("all");
    showCompletedHistory = false;
    await refreshTodos();
  }

  function renderTodos() {
    todoList.innerHTML = "";
    const visibleTodos = sortTodos(getVisibleTodos());

    if (visibleTodos.length === 0) {
      todoList.appendChild(createEmptyState());
      updateSummary();
      renderCompletedHistory();
      return;
    }

    visibleTodos.forEach((todo) => {
      const item = document.createElement("li");
      item.className = `todo-item ${todo.completed ? "completed" : ""}`;
      const priorityLabel =
        todo.priority.charAt(0).toUpperCase() + todo.priority.slice(1);
      const notesMarkup = todo.notes
        ? `<p class="todo-notes">${escapeHtml(todo.notes)}</p>`
        : "";
      const dueChipClass = isOverdue(todo)
        ? "meta-chip overdue-chip"
        : "meta-chip";
      const overdueLabel = getOverdueLabel(todo);
      const dueChipText = todo.dueDate
        ? `${overdueLabel ? `${overdueLabel} - ` : ""}${formatDate(todo.dueDate)}${todo.dueTime ? `, ${formatTime(todo.dueTime)}` : ""}`
        : "No due date";
      const categoryClass = getCategoryClass(todo.category);

      item.innerHTML = `
                    <input type="checkbox" class="todo-checkbox" ${todo.completed ? "checked" : ""} aria-label="Mark task complete">
                    <div class="todo-main">
                        <div class="todo-topline">
                            <span class="todo-text"></span>
                            <span class="badge priority-${todo.priority}">${priorityLabel}</span>
                        </div>
                        ${notesMarkup}
                        <div class="todo-meta">
                            <span class="meta-chip category-chip ${categoryClass}">${escapeHtml(todo.category)}</span>
                            <span class="meta-chip">${formatStatus(todo.status || "planned")}</span>
                            <span class="${dueChipClass}">${dueChipText}</span>
                            <span class="meta-chip">Added ${formatDate(todo.createdAt.split("T")[0])}</span>
                        </div>
                    </div>
                    <div class="task-actions">
                        <button class="edit-btn" aria-label="Edit task">Edit</button>
                        <button class="delete-btn" aria-label="Delete task">Remove</button>
                    </div>
                `;

      item.querySelector(".todo-text").textContent = todo.text;

      item
        .querySelector(".todo-checkbox")
        .addEventListener("change", async (event) => {
          const updatedTodo = {
            ...todo,
            completed: event.target.checked,
            completedAt: event.target.checked ? new Date().toISOString() : "",
          };
          await putTodo(updatedTodo);
          await refreshTodos();
        });
      item.querySelector(".edit-btn").addEventListener("click", () => {
        fillFormForEdit(todo);
      });

      item.querySelector(".delete-btn").addEventListener("click", async () => {
        const shouldDelete = window.confirm(
          `Remove "${todo.text}" from your task list?`,
        );
        if (!shouldDelete) {
          return;
        }

        await deleteTodoFromDb(todo.id);
        if (editingTodoId === todo.id) {
          resetForm();
        }
        await refreshTodos();
      });

      todoList.appendChild(item);
    });

    updateSummary();
    renderCompletedHistory();
  }

  async function saveTask() {
    const text = todoInput.value.trim();
    const notes = notesInput.value.trim();

    if (!text) {
      todoInput.focus();
      return;
    }

    const task = {
      id: editingTodoId || Date.now(),
      text,
      notes,
      category: categoryInput.value,
      priority: priorityInput.value,
      status: statusInput.value,
      dueDate: dateInput.value,
      dueTime: timeInput.value,
      archived: false,
      completed: false,
      completedAt: "",
      createdAt: new Date().toISOString(),
    };
    if (editingTodoId) {
      const existingTask = todos.find((todo) => todo.id === editingTodoId);
      Object.assign(task, {
        archived: existingTask?.archived ?? false,
        completed: existingTask?.completed ?? false,
        completedAt: existingTask?.completedAt ?? "",
        createdAt: existingTask?.createdAt ?? task.createdAt,
      });
    }
    await putTodo(task);
    resetForm();
    await refreshTodos();
    await runReminderChecks();
  }

  async function updateNotificationPreference(shouldEnable) {
    if (!("Notification" in window)) {
      notificationsEnabled = false;
      updateNotificationStatus();
      return;
    }

    if (!shouldEnable) {
      notificationsEnabled = false;
      await setSetting("notificationsEnabled", false);
      updateNotificationStatus();
      return;
    }

    let permission = Notification.permission;
    if (permission !== "granted") {
      permission = await Notification.requestPermission();
    }

    notificationsEnabled = permission === "granted";
    await setSetting("notificationsEnabled", notificationsEnabled);
    updateNotificationStatus();

    if (notificationsEnabled) {
      await runReminderChecks(true);
    }
  }

  async function applyThemePreference(nextDarkMode) {
    isDarkMode = nextDarkMode;
    document.body.classList.toggle("dark-mode", isDarkMode);
    themeToggle.textContent = isDarkMode ? "Light mode" : "Dark mode";
    await setSetting("darkMode", isDarkMode);
  }

  async function loadNotificationLog() {
    notificationLog = (await getSetting("notificationLog", {})) || {};
  }

  async function markNotificationSent(key) {
    notificationLog[key] = new Date().toISOString();

    const retentionLimit = Date.now() - 7 * 24 * 60 * 60 * 1000;
    notificationLog = Object.fromEntries(
      Object.entries(notificationLog).filter(
        ([, value]) => new Date(value).getTime() > retentionLimit,
      ),
    );

    await setSetting("notificationLog", notificationLog);
  }

  function shouldSendNotification(key) {
    return !notificationLog[key];
  }

  function sendBrowserNotification(title, body) {
    if (!("Notification" in window) || Notification.permission !== "granted") {
      return;
    }

    new Notification(title, {
      body,
      icon: "",
      tag: title,
    });
  }

  async function runReminderChecks(forceSummary = false) {
    if (
      !("Notification" in window) ||
      Notification.permission !== "granted" ||
      !notificationsEnabled
    ) {
      return;
    }

    const now = new Date();
    const openTasks = todos.filter((todo) => !todo.completed);

    for (const todo of openTasks) {
      const dueDateTime = buildDueDateTime(todo);
      if (!dueDateTime) {
        continue;
      }

      const diffMinutes = Math.round((dueDateTime - now) / 60000);

      if (diffMinutes >= 0 && diffMinutes <= DEFAULT_REMINDER_MINUTES) {
        const key = `soon-${todo.id}-${todo.dueDate}-${todo.dueTime || "date"}`;
        if (shouldSendNotification(key)) {
          sendBrowserNotification(
            `Upcoming: ${todo.text}`,
            `${formatDate(todo.dueDate)}${todo.dueTime ? ` at ${formatTime(todo.dueTime)}` : ""}`,
          );
          await markNotificationSent(key);
        }
      }

      if (diffMinutes < 0) {
        const key = `overdue-${todo.id}-${todo.dueDate}-${todo.dueTime || "date"}`;
        if (shouldSendNotification(key)) {
          sendBrowserNotification(
            `Overdue: ${todo.text}`,
            "This task has passed its due time. Open your planner to update it.",
          );
          await markNotificationSent(key);
        }
      }
    }
  }

  function startReminderLoop() {
    clearInterval(reminderTimer);
    reminderTimer = setInterval(() => {
      runReminderChecks();
    }, 60000);
  }

  function toggleMenu() {
    mobileMenu.classList.toggle("active");
    navLinks.classList.toggle("active");
  }

  async function initApp() {
    db = await openDatabase();
    await migrateLegacyTodos();
    await removeDemoTodos();
    await loadNotificationLog();
    isDarkMode = await getSetting("darkMode", false);
    document.body.classList.toggle("dark-mode", isDarkMode);
    themeToggle.textContent = isDarkMode ? "Light mode" : "Dark mode";
    notificationsEnabled = await getSetting("notificationsEnabled", false);
    todos = await getAllTodosFromDb();
    updateNotificationStatus();
    renderTodos();
    startReminderLoop();
    await runReminderChecks();
  }

  addBtn.addEventListener("click", saveTask);
  cancelEditBtn.addEventListener("click", resetForm);
  notificationsToggle.addEventListener("change", (event) => {
    updateNotificationPreference(event.target.checked);
  });
  themeToggle.addEventListener("click", () => {
    applyThemePreference(!isDarkMode);
  });

  todoInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      saveTask();
    }
  });

  searchInput.addEventListener("input", (event) => {
    searchTerm = event.target.value.trim().toLowerCase();
    renderTodos();
  });

  filterButtons.forEach((button) => {
    button.addEventListener("click", () => {
      setActiveFilter(button.dataset.filter);
    });
  });

  focusFilterButtons.forEach((button) => {
    button.addEventListener("click", () => {
      setActiveFilter(button.dataset.focusFilter, {
        clearSearch: true,
        scrollToBoard: true,
      });
    });
  });

  dateShortcutButtons.forEach((button) => {
    button.addEventListener("click", () => {
      if (button.dataset.date === "today") {
        dateInput.value = todayKey;
        return;
      }

      if (button.dataset.date === "tomorrow") {
        dateInput.value = getDateKeyFromOffset(1);
        return;
      }

      if (button.dataset.date === "weekend") {
        dateInput.value = getWeekendKey();
        return;
      }

      dateInput.value = "";
    });
  });

  clearBtn.addEventListener("click", async () => {
    await clearCompletedFromDb();
    await refreshTodos();
  });

  resetAllBtn.addEventListener("click", resetAllTasks);

  completedHistoryBtn.addEventListener("click", () => {
    showCompletedHistory = !showCompletedHistory;
    renderCompletedHistory();
  });

  mobileMenu.addEventListener("click", toggleMenu);
  mobileMenu.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggleMenu();
    }
  });

  initApp();
})();

(() => {
  if (
    !document.querySelector(".mobile-menu") ||
    !document.querySelector(".nav-links")
  ) {
    return;
  }

  const mobileMenu = document.querySelector(".mobile-menu");
  const navLinks = document.querySelector(".nav-links");
  const navItems = navLinks.querySelectorAll("a");
  const pageViews = document.querySelectorAll(".page-view");

  function applyPageView() {
    const currentHash = window.location.hash === "#about" ? "#about" : "#home";

    pageViews.forEach((view) => {
      view.classList.toggle("hidden-view", `#${view.id}` !== currentHash);
    });

    navItems.forEach((link) => {
      link.classList.toggle(
        "active",
        link.getAttribute("href") === currentHash,
      );
    });

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  navLinks.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", () => {
      mobileMenu.classList.remove("active");
      navLinks.classList.remove("active");
    });
  });

  window.addEventListener("hashchange", applyPageView);
  applyPageView();
})();
