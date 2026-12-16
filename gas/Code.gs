/**
 * 展示会 受注受付フォーム用 Google Apps Script（スプレッドシート保存＋確認メール自動送信）
 *
 * 【セットアップ手順】
 * 1. 新しい Google スプレッドシートを作成
 * 2. メニュー「拡張機能」→「Apps Script」を開く
 * 3. このファイルの中身を貼り付けて保存
 * 4. 右上の「デプロイ」→「新しいデプロイ」→ 種類「ウェブアプリ」
 *    - 次のユーザーとして実行: 自分
 *    - アクセスできるユーザー: 全員
 * 5. 初回のみ権限承認画面が出るので許可（スプレッドシート書き込み＋メール送信）
 * 6. 発行された URL（https://script.google.com/macros/s/.../exec）を
 *    受注フォームの「管理」画面（または app.js の DEFAULT_GAS_URL）に設定
 */

// 必要なら管理者にも控えメールを送るアドレスを設定（空ならお客様のみ）
var OWNER_NOTIFY_EMAIL = "";
var SENDER_NAME = "展示会 受注受付";

/**
 * 初回権限承認用（Apps Script エディタで1回だけ「実行」してください）
 * スプレッドシートの見出し行作成＋メール送信権限の承認をまとめて行います。
 */
function authorizeOnce() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  if (sheet.getLastRow() === 0) {
    sheet.appendRow([
      "受付ID",
      "受付日時",
      "お名前",
      "電話番号",
      "メールアドレス",
      "郵便番号",
      "住所1",
      "住所2",
      "ご注文内容",
      "確認メール"
    ]);
  }
  var quota = MailApp.getRemainingDailyQuota();
  Logger.log("権限承認OK / 本日のメール送信残り枠: " + quota);
}

function doPost(e) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();

    // 初回のみ見出し行を追加
    if (sheet.getLastRow() === 0) {
      sheet.appendRow([
        "受付ID",
        "受付日時",
        "お名前",
        "電話番号",
        "メールアドレス",
        "郵便番号",
        "住所1",
        "住所2",
        "ご注文内容",
        "確認メール"
      ]);
    }

    var data = JSON.parse(e.postData.contents);
    var fullAddress = [
      data.zip ? "〒" + data.zip : "",
      data.address1 || "",
      data.address2 || ""
    ].filter(Boolean).join(" ");

    var mailSent = false;
    var mailStatus = "未送信";

    if (data.email) {
      try {
        var subject = "【受付完了】ご注文を承りました（" + (data.id || "") + "）";
        var body = [
          (data.name || "") + " 様",
          "",
          "このたびはご来場・ご注文いただき誠にありがとうございます。",
          "以下の内容で受付を完了いたしました。",
          "",
          "────────────────────",
          "受付番号: " + (data.id || ""),
          "お名前: " + (data.name || ""),
          "電話番号: " + (data.phone || ""),
          "お届け先: " + fullAddress,
          "ご注文内容:",
          data.orderDetail || "（記載なし）",
          "────────────────────",
          "",
          "内容に誤りがございましたら、本メールへご返信ください。"
        ].join("\n");

        MailApp.sendEmail({
          to: data.email,
          subject: subject,
          body: body,
          name: SENDER_NAME
        });
        mailSent = true;
        mailStatus = "送信済み";

        if (OWNER_NOTIFY_EMAIL) {
          MailApp.sendEmail({
            to: OWNER_NOTIFY_EMAIL,
            subject: "【新規受注】" + (data.name || "") + " 様（" + (data.id || "") + "）",
            body: body,
            name: SENDER_NAME
          });
        }
      } catch (mailErr) {
        mailStatus = "送信エラー: " + String(mailErr);
      }
    }

    sheet.appendRow([
      data.id || "",
      data.createdAt || new Date().toISOString(),
      data.name || "",
      data.phone || "",
      data.email || "",
      data.zip || "",
      data.address1 || "",
      data.address2 || "",
      data.orderDetail || "",
      mailStatus
    ]);

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true, mailSent: mailSent }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}
