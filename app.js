(() => {
  const STORAGE_KEY = "expo_orders_v1";
  const GAS_URL_KEY = "expo_gas_url_v1";
  const PRODUCT_NAME = "Ceremony dress（セレモニードレス／ブラック）";
  const PRODUCT_PRICE = "¥89,100（税込）";

  // 必要に応じてデプロイ後にここへ GAS URL を固定で埋め込むこともできます
  const DEFAULT_GAS_URL = "https://script.google.com/macros/s/AKfycbwdy67uJMldgDUrxwsXGactvUzTWSbbH7h2PBLDKK-cWsOLoQnsGHEr3wlQ6sseEGqgpw/exec";

  const form = document.getElementById("order-form");
  const zipInput = document.getElementById("zip");
  const zipSearchBtn = document.getElementById("zip-search-btn");
  const zipMessage = document.getElementById("zip-message");
  const address1Input = document.getElementById("address1");
  const address2Input = document.getElementById("address2");
  const formError = document.getElementById("form-error");
  const submitBtn = document.getElementById("submit-btn");
  const clearFormBtn = document.getElementById("clear-form-btn");

  const staffTopbar = document.getElementById("staff-topbar");
  const networkStatus = document.getElementById("network-status");
  const orderCountBadge = document.getElementById("order-count-badge");

  // スタッフ管理バーは ?admin=1 指定時のみ表示（お客様画面には出さない）
  if (staffTopbar && new URLSearchParams(window.location.search).get("admin") === "1") {
    staffTopbar.hidden = false;
    staffTopbar.style.display = "";
  }

  const thanksOverlay = document.getElementById("thanks-overlay");
  const thanksMessage = document.getElementById("thanks-message");
  const thanksSyncNote = document.getElementById("thanks-sync-note");
  const nextOrderBtn = document.getElementById("next-order-btn");

  const adminOverlay = document.getElementById("admin-overlay");
  const openAdminBtn = document.getElementById("open-admin-btn");
  const closeAdminBtn = document.getElementById("close-admin-btn");
  const gasUrlInput = document.getElementById("gas-url-input");
  const saveGasUrlBtn = document.getElementById("save-gas-url-btn");
  const gasUrlStatus = document.getElementById("gas-url-status");
  const summaryText = document.getElementById("summary-text");
  const syncPendingBtn = document.getElementById("sync-pending-btn");
  const exportCsvBtn = document.getElementById("export-csv-btn");
  const deleteAllBtn = document.getElementById("delete-all-btn");
  const syncResult = document.getElementById("sync-result");
  const ordersTbody = document.getElementById("orders-tbody");

  let lastSearchedZip = "";

  // ===== ローカル保存 =====
  function loadOrders() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  function saveOrders(orders) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(orders));
    updateCountBadge();
  }

  function getGasUrl() {
    return (localStorage.getItem(GAS_URL_KEY) || DEFAULT_GAS_URL || "").trim();
  }

  function setGasUrl(url) {
    localStorage.setItem(GAS_URL_KEY, url.trim());
  }

  // ===== ネットワーク状態表示 =====
  function updateNetworkStatus() {
    const online = navigator.onLine;
    networkStatus.classList.toggle("online", online);
    networkStatus.classList.toggle("offline", !online);
    const label = networkStatus.querySelector(".status-label");
    if (label) {
      label.textContent = online ? "オンライン" : "オフライン";
    }
  }

  window.addEventListener("online", updateNetworkStatus);
  window.addEventListener("offline", updateNetworkStatus);
  updateNetworkStatus();

  // ===== 郵便番号 → 住所自動入力 =====
  function normalizeZip(value) {
    return value
      .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
      .replace(/[^0-9]/g, "");
  }

  function setZipHint(text, type = "") {
    zipMessage.textContent = text;
    zipMessage.className = "field-hint" + (type ? ` ${type}` : "");
  }

  async function lookupZip(rawValue, { autoFocusNext = false } = {}) {
    const digits = normalizeZip(rawValue);
    if (digits.length !== 7) {
      setZipHint("郵便番号は7桁の数字で入力してください", "error");
      return;
    }

    zipInput.value = `${digits.slice(0, 3)}-${digits.slice(3)}`;

    if (!navigator.onLine) {
      setZipHint("オフラインのため自動検索できません。住所をそのままご入力ください。", "error");
      return;
    }

    lastSearchedZip = digits;
    zipSearchBtn.disabled = true;
    setZipHint("住所を検索中...");

    try {
      const res = await fetch(`https://zipcloud.ibsnet.co.jp/api/search?zipcode=${digits}`);
      if (!res.ok) throw new Error("HTTP error");
      const data = await res.json();

      if (data.status === 200 && Array.isArray(data.results) && data.results.length > 0) {
        const hit = data.results[0];
        address1Input.value = `${hit.address1}${hit.address2}${hit.address3}`;
        setZipHint("住所を自動入力しました", "ok");
        if (autoFocusNext) {
          address2Input.focus();
        }
      } else {
        setZipHint("該当する住所が見つかりませんでした。手入力してください。", "error");
      }
    } catch {
      setZipHint("住所検索に接続できませんでした。手入力してください。", "error");
    } finally {
      zipSearchBtn.disabled = false;
    }
  }

  zipInput.addEventListener("input", () => {
    const digits = normalizeZip(zipInput.value);
    if (digits.length === 7 && digits !== lastSearchedZip) {
      lookupZip(digits, { autoFocusNext: true });
    } else if (digits.length < 7) {
      lastSearchedZip = "";
      setZipHint("");
    }
  });

  zipSearchBtn.addEventListener("click", () => {
    lookupZip(zipInput.value, { autoFocusNext: true });
  });

  // ===== Google スプレッドシート & 確認メール (GAS) 送信 =====
  async function postOrderToGas(order, gasUrl) {
    const res = await fetch(gasUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(order),
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const text = await res.text();
    try {
      const json = JSON.parse(text);
      if (json && json.ok === false) {
        throw new Error(json.error || "GAS error");
      }
      return json;
    } catch {
      return { ok: true };
    }
  }

  // ===== フォーム送信 =====
  function showFormError(msg) {
    formError.textContent = msg;
    formError.hidden = false;
  }

  function hideFormError() {
    formError.textContent = "";
    formError.hidden = true;
  }

  function resetForm() {
    form.reset();
    lastSearchedZip = "";
    setZipHint("");
    hideFormError();
  }

  clearFormBtn.addEventListener("click", () => {
    if (confirm("入力内容をクリアしますか？")) {
      resetForm();
      document.getElementById("name").focus();
    }
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    hideFormError();

    const fd = new FormData(form);
    const size = (fd.get("size") || "").toString().trim();
    const name = (fd.get("name") || "").toString().trim();
    const phone = (fd.get("phone") || "").toString().trim();
    const email = (fd.get("email") || "").toString().trim();
    const address1 = (fd.get("address1") || "").toString().trim();
    const agreed = fd.get("agree") === "on";

    if (!size) {
      showFormError("サイズを選択してください。");
      return;
    }

    if (!name || !phone || !email || !address1) {
      showFormError("必須項目（お名前・電話番号・メールアドレス・住所）をご入力ください。");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showFormError("メールアドレスの形式が正しくありません。");
      return;
    }

    if (!agreed) {
      showFormError("ご確認事項をお読みのうえ、「全ての項目に同意する」にチェックを入れてください。");
      return;
    }

    const note = (fd.get("orderDetail") || "").toString().trim();
    const productLine = `${PRODUCT_NAME} / ${size} / ${PRODUCT_PRICE}`;
    const orderDetail = note ? `${productLine}\n備考: ${note}` : productLine;

    const order = {
      id: `ORD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      product: PRODUCT_NAME,
      price: PRODUCT_PRICE,
      size,
      name,
      phone,
      email,
      zip: (fd.get("zip") || "").toString().trim(),
      address1,
      address2: (fd.get("address2") || "").toString().trim(),
      note,
      orderDetail,
      agreed: true,
      synced: false,
    };

    submitBtn.disabled = true;
    submitBtn.textContent = "送信中...";

    // まず必ず端末内に保存（電波不良でも取りこぼさない）
    const orders = loadOrders();
    orders.unshift(order);
    saveOrders(orders);

    const gasUrl = getGasUrl();
    let syncNote = "端末内に保存しました（スプレッドシート未連携のため確認メール未送信）";

    if (gasUrl && navigator.onLine) {
      try {
        const result = await postOrderToGas(order, gasUrl);
        order.synced = true;
        saveOrders(orders);
        if (result && result.mailSent === false) {
          syncNote = "受付データを保存しました（確認メールの送信に失敗しました）";
        } else {
          syncNote = `${email} 宛に確認メールを送信しました`;
        }
      } catch {
        syncNote = "通信エラーのため端末内に一時保存しました（あとで管理画面から同期できます）";
      }
    } else if (gasUrl && !navigator.onLine) {
      syncNote = "オフラインのため端末内に一時保存しました（オンライン復帰後に同期できます）";
    }

    submitBtn.disabled = false;
    submitBtn.textContent = "受付を完了する";

    thanksMessage.textContent = `${order.name} 様のご入力を受け付けました。`;
    thanksSyncNote.textContent = syncNote;
    thanksOverlay.hidden = false;
  });

  nextOrderBtn.addEventListener("click", () => {
    thanksOverlay.hidden = true;
    resetForm();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  // ===== 管理画面 =====
  function updateCountBadge() {
    const orders = loadOrders();
    orderCountBadge.textContent = String(orders.length);
  }

  function formatDate(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderAdmin() {
    const orders = loadOrders();
    const pendingCount = orders.filter((o) => !o.synced).length;
    summaryText.textContent = `合計 ${orders.length} 件（未送信 ${pendingCount} 件）`;
    gasUrlInput.value = getGasUrl();

    if (orders.length === 0) {
      ordersTbody.innerHTML = '<tr><td colspan="6" class="empty-cell">まだ受付データがありません</td></tr>';
      return;
    }

    ordersTbody.innerHTML = orders
      .map((o) => {
        const fullAddr = [o.zip ? `〒${o.zip}` : "", o.address1, o.address2].filter(Boolean).join(" ");
        const badge = o.synced
          ? '<span class="sync-badge synced">同期済み</span>'
          : '<span class="sync-badge pending">未送信</span>';

        return `
          <tr>
            <td>${escapeHtml(formatDate(o.createdAt))}</td>
            <td><strong>${escapeHtml(o.name)}</strong></td>
            <td>
              ${escapeHtml(o.phone)}
              ${o.email ? `<span class="cell-sub">${escapeHtml(o.email)}</span>` : ""}
            </td>
            <td>
              ${escapeHtml(fullAddr)}
              ${o.orderDetail ? `<span class="cell-sub">内容: ${escapeHtml(o.orderDetail)}</span>` : ""}
            </td>
            <td>${badge}</td>
            <td><button type="button" class="delete-row-btn" data-id="${escapeHtml(o.id)}">削除</button></td>
          </tr>
        `;
      })
      .join("");
  }

  openAdminBtn.addEventListener("click", () => {
    syncResult.textContent = "";
    gasUrlStatus.textContent = "";
    renderAdmin();
    adminOverlay.hidden = false;
  });

  closeAdminBtn.addEventListener("click", () => {
    adminOverlay.hidden = true;
  });

  adminOverlay.addEventListener("click", (e) => {
    if (e.target === adminOverlay) {
      adminOverlay.hidden = true;
    }
  });

  saveGasUrlBtn.addEventListener("click", () => {
    const url = gasUrlInput.value.trim();
    if (url && !/^https:\/\/script\.google\.com\//.test(url)) {
      gasUrlStatus.textContent = "Google Apps Script の URL（https://script.google.com/...）を入力してください";
      gasUrlStatus.className = "field-hint error";
      return;
    }
    setGasUrl(url);
    gasUrlStatus.textContent = url ? "連携 URL を保存しました" : "連携 URL を解除しました";
    gasUrlStatus.className = "field-hint ok";
  });

  syncPendingBtn.addEventListener("click", async () => {
    const gasUrl = getGasUrl();
    if (!gasUrl) {
      syncResult.textContent = "先に Google Apps Script の URL を保存してください。";
      syncResult.className = "field-hint error";
      return;
    }
    if (!navigator.onLine) {
      syncResult.textContent = "現在オフラインです。ネットワーク接続後に再度お試しください。";
      syncResult.className = "field-hint error";
      return;
    }

    const orders = loadOrders();
    const pending = orders.filter((o) => !o.synced);
    if (pending.length === 0) {
      syncResult.textContent = "未送信のデータはありません。";
      syncResult.className = "field-hint ok";
      return;
    }

    syncPendingBtn.disabled = true;
    syncResult.textContent = `${pending.length} 件を同期中...`;
    syncResult.className = "field-hint";

    let okCount = 0;
    let failCount = 0;

    for (const order of [...pending].reverse()) {
      try {
        await postOrderToGas(order, gasUrl);
        order.synced = true;
        okCount += 1;
      } catch {
        failCount += 1;
      }
    }

    saveOrders(orders);
    renderAdmin();
    syncPendingBtn.disabled = false;

    if (failCount === 0) {
      syncResult.textContent = `${okCount} 件すべてをスプレッドシートへ同期し、確認メールを送信しました。`;
      syncResult.className = "field-hint ok";
    } else {
      syncResult.textContent = `${okCount} 件同期、${failCount} 件失敗しました。`;
      syncResult.className = "field-hint error";
    }
  });

  ordersTbody.addEventListener("click", (e) => {
    const btn = e.target.closest(".delete-row-btn");
    if (!btn) return;
    const id = btn.dataset.id;
    if (!confirm("この受付データを削除しますか？")) return;
    const next = loadOrders().filter((o) => o.id !== id);
    saveOrders(next);
    renderAdmin();
  });

  deleteAllBtn.addEventListener("click", () => {
    const orders = loadOrders();
    if (orders.length === 0) return;
    if (!confirm(`端末内の受付データ ${orders.length} 件をすべて削除しますか？（CSV 出力済みかご確認ください）`)) {
      return;
    }
    saveOrders([]);
    renderAdmin();
  });

  // ===== CSV 出力（Excel で文字化けしない BOM 付き UTF-8） =====
  function csvCell(value) {
    const str = String(value ?? "").replace(/\r?\n/g, " ");
    return `"${str.replace(/"/g, '""')}"`;
  }

  exportCsvBtn.addEventListener("click", () => {
    const orders = loadOrders();
    if (orders.length === 0) {
      syncResult.textContent = "書き出すデータがありません。";
      syncResult.className = "field-hint error";
      return;
    }

    const headers = [
      "受付ID",
      "受付日時",
      "商品",
      "サイズ",
      "価格",
      "お名前",
      "電話番号",
      "メールアドレス",
      "郵便番号",
      "住所1",
      "住所2",
      "ご注文内容",
      "同意確認",
      "同期状態",
    ];

    const rows = [...orders].reverse().map((o) => [
      o.id,
      o.createdAt,
      o.product || "",
      o.size || "",
      o.price || "",
      o.name,
      o.phone,
      o.email,
      o.zip,
      o.address1,
      o.address2,
      o.orderDetail,
      o.agreed ? "同意済み" : "",
      o.synced ? "同期済み" : "未送信",
    ]);

    const csv = "\uFEFF" + [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `expo-orders-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  });

  // ===== PWA Service Worker 登録 =====
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {
        // file:// で直接開いた場合などは無視
      });
    });
  }

  updateCountBadge();
})();
