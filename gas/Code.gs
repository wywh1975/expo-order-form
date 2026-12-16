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
var SENDER_NAME = "MeisMe 受注受付";

function ensureHeaders(sheet) {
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
      "確認メール",
      "サイズ"
    ]);
  } else if (!sheet.getRange(1, 11).getValue()) {
    sheet.getRange(1, 11).setValue("サイズ");
  }
}

/**
 * 初回権限承認用（Apps Script エディタで1回だけ「実行」してください）
 * スプレッドシートの見出し行作成＋メール送信権限の承認をまとめて行います。
 */
function authorizeOnce() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  ensureHeaders(sheet);
  var quota = MailApp.getRemainingDailyQuota();
  Logger.log("権限承認OK / 本日のメール送信残り枠: " + quota);
}

function doPost(e) {
  try {
    var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();

    // 初回は見出し行を追加、既存シートにはK列「サイズ」見出しを自動補完
    ensureHeaders(sheet);

    var data = JSON.parse(e.postData.contents);
    var fullAddress = [
      data.zip ? "〒" + data.zip : "",
      data.address1 || "",
      data.address2 || ""
    ].filter(Boolean).join(" ");

    var sizeText = data.size || "";
    var baseProduct = [data.product || "", data.price || ""].filter(Boolean).join(" / ");
    var orderSummary = baseProduct
      ? (data.note ? baseProduct + "\n備考: " + data.note : baseProduct)
      : (data.orderDetail || "");

    var mailSent = false;
    var mailStatus = "未送信";

    if (data.email) {
      try {
        var subject = "【受付完了】ご注文を承りました（" + (data.id || "") + "）";
        var bodyLines = [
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
          orderSummary || "（記載なし）"
        ];
        if (sizeText) {
          bodyLines.push("サイズ: " + sizeText);
        }
        var body = bodyLines.concat([
          "────────────────────",
          "",
          "■ ご注文に関するご確認事項（ご同意済み）",
          "",
          "【先行受注販売について】",
          "受注期間：2026年12月18日（金）〜12月22日（火）23:59",
          "発送時期：2027年4月以降、順次発送予定",
          "",
          "先行受注価格：¥89,100（税込）",
          "一般販売予定価格：¥99,000（税込）",
          "",
          "先行受注期間中は特別価格にてご注文いただけます。",
          "",
          "【受注販売に関する注意事項】",
          "・こちらの商品は受注生産となります。2027年4月以降の発送を予定しているため、3月の卒園式・卒業式には間に合いません。また、4月の入園式・入学式を含め、特定の日までのお届けはお約束いたしかねます。ご着用予定日と発送時期を十分にご確認のうえ、ご注文ください。",
          "・ご注文確定後のお客様都合によるキャンセル、サイズ・数量の変更、および商品お届け後のお客様都合による返品・交換はお受けいたしかねます。",
          "・商品に不良がある場合、またはご注文内容と異なる商品が届いた場合は、当店にて対応させていただきます。商品到着後、速やかにご連絡ください。",
          "・生産や物流の都合上、発送時期が前後する場合がございます。また、お届け日のご指定はお受けいたしかねます。大幅な納期の遅延が生じる場合には、別途ご案内させていただきます。",
          "・ご注文後にお届け先住所やご連絡先に変更が生じた場合は、MeisMe公式LINEまでお早めにご連絡ください。",
          "・万が一、生産上の都合により商品をご用意できない場合は、お支払いいただいた代金を速やかに全額返金させていただきます。",
          "",
          "【個人情報の取り扱いについて】",
          "本フォームにてご登録いただいた個人情報は、ご注文の管理、商品の発送、ご注文に関するご連絡およびアフターサービスのために利用いたします。",
          "",
          "以上の内容をあらかじめご了承のうえ、ご注文くださいますようお願いいたします。",
          "（※ご注文時に全ての項目へご同意いただいております）",
          "────────────────────",
          "",
          "内容に誤りがございましたら、本メールへご返信ください。"
        ]).join("\n");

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
      orderSummary,
      mailStatus,
      sizeText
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
