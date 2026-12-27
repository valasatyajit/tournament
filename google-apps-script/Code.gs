/**
 * Lion eSports — BGMI New Year Cup 2027
 * Google Apps Script Web App API for Registrations, Drive Screenshots, and Payment Settings.
 *
 * Matches your exact 13-column sheet headers:
 * RegistrationID, DateTime, TeamName, CaptainName, Mobile,
 * Player1, Player2, Player3, Player4, Substitute,
 * PaymentStatus, TransactionID, ScreenshotURL
 *
 * DEPLOYMENT STEPS:
 * 1. Open your Google Sheet and copy its Spreadsheet ID from the URL:
 *    https://docs.google.com/spreadsheets/d/<SPREADSHEET_ID>/edit
 * 2. Open Extensions -> Apps Script, paste this entire file into Code.gs, and save.
 *    (If using a standalone script, paste your Spreadsheet ID into SPREADSHEET_ID below.)
 * 3. In the Apps Script editor, select `testAppendRegistration` and click Run once to
 *    grant Sheets + Drive permissions and confirm a test row saves into your sheet.
 * 4. Click Deploy -> New deployment (or Manage deployments -> Edit -> New version):
 *    - Select type: Web app
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 5. Copy the Web app URL (https://script.google.com/macros/s/.../exec) and set it
 *    in your app's APPS_SCRIPT_URL environment variable.
 */

var SPREADSHEET_ID = ''; // <-- Paste your Spreadsheet ID here if using a standalone script
var REGISTRATIONS_SHEET = 'Registrations';
var SETTINGS_SHEET = 'Settings';
var DRIVE_FOLDER_NAME = 'Lion eSports Payment Screenshots';
var ALLOWED_STATUSES = ['Pending Verification', 'Confirmed', 'Rejected'];

var REGISTRATION_HEADERS = [
  'RegistrationID',
  'DateTime',
  'TeamName',
  'CaptainName',
  'Mobile',
  'Player1',
  'Player2',
  'Player3',
  'Player4',
  'Substitute',
  'PaymentStatus',
  'TransactionID',
  'ScreenshotURL',
];

function getSpreadsheet_() {
  var propId = String(
    PropertiesService.getScriptProperties().getProperty('SHEET_ID') || ''
  ).trim();
  var targetId = propId || String(SPREADSHEET_ID || '').trim();

  if (targetId && targetId !== 'YOUR_SPREADSHEET_ID_HERE') {
    try {
      return SpreadsheetApp.openById(targetId);
    } catch (err) {
      throw new Error(
        'Cannot open Spreadsheet ID "' +
          targetId +
          '". Verify SPREADSHEET_ID and edit permissions: ' +
          (err && err.message ? err.message : err)
      );
    }
  }

  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) {
    return active;
  }

  throw new Error(
    'Spreadsheet ID is not set. Paste your Spreadsheet ID into SPREADSHEET_ID at the top of Code.gs (or attach this script via Extensions -> Apps Script).'
  );
}

function normalizeHeader_(val) {
  return String(val || '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
}

function findSheetByName_(ss, targetName) {
  var exact = ss.getSheetByName(targetName);
  if (exact) return exact;

  var normalizedTarget = String(targetName || '').trim().toLowerCase();
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var name = String(sheets[i].getName() || '').trim().toLowerCase();
    if (name === normalizedTarget) {
      return sheets[i];
    }
  }
  return null;
}

function findSheetWithRegistrationHeaders_(ss) {
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    var sheet = sheets[i];
    if (sheet.getLastRow() < 1 || sheet.getLastColumn() < 3) continue;
    var headerRow = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
    var normalized = headerRow.map(normalizeHeader_);
    if (
      normalized.indexOf('registrationid') !== -1 &&
      normalized.indexOf('teamname') !== -1
    ) {
      return sheet;
    }
  }
  return null;
}

function getOrCreateRegistrationsSheet_() {
  var ss = getSpreadsheet_();
  var sheet = findSheetByName_(ss, REGISTRATIONS_SHEET);

  // If no "Registrations" tab exists, reuse an existing tab (e.g. Sheet1) that already has RegistrationID & TeamName headers
  if (!sheet) {
    sheet = findSheetWithRegistrationHeaders_(ss);
  }

  if (!sheet) {
    sheet = ss.insertSheet(REGISTRATIONS_SHEET);
    sheet.appendRow(REGISTRATION_HEADERS);
    sheet.setFrozenRows(1);
    SpreadsheetApp.flush();
    return sheet;
  }

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(REGISTRATION_HEADERS);
    sheet.setFrozenRows(1);
    SpreadsheetApp.flush();
    return sheet;
  }

  var width = Math.max(sheet.getLastColumn(), REGISTRATION_HEADERS.length);
  var firstRow = sheet.getRange(1, 1, 1, width).getValues()[0];
  var row1HasText = firstRow.some(function (cell) {
    return String(cell || '').trim() !== '';
  });
  if (!row1HasText) {
    sheet.getRange(1, 1, 1, REGISTRATION_HEADERS.length).setValues([REGISTRATION_HEADERS]);
    sheet.setFrozenRows(1);
    SpreadsheetApp.flush();
  }

  return sheet;
}

function resolveColumnMap_(sheet) {
  var fallback = {
    registrationId: 0,
    submittedAt: 1,
    teamName: 2,
    captainName: 3,
    mobileNumber: 4,
    player1Name: 5,
    player2Name: 6,
    player3Name: 7,
    player4Name: 8,
    substituteName: 9,
    paymentStatus: 10,
    transactionId: 11,
    screenshotUrl: 12,
    width: REGISTRATION_HEADERS.length,
  };

  if (sheet.getLastRow() < 1 || sheet.getLastColumn() < 1) {
    return fallback;
  }

  var width = Math.max(sheet.getLastColumn(), REGISTRATION_HEADERS.length);
  var headers = sheet.getRange(1, 1, 1, width).getValues()[0].map(normalizeHeader_);

  function findCol(aliases, defaultIdx) {
    for (var a = 0; a < aliases.length; a++) {
      var idx = headers.indexOf(aliases[a]);
      if (idx !== -1) return idx;
    }
    return defaultIdx;
  }

  return {
    registrationId: findCol(['registrationid'], 0),
    submittedAt: findCol(['datetime', 'submittedat'], 1),
    teamName: findCol(['teamname', 'squadname'], 2),
    captainName: findCol(['captainname'], 3),
    mobileNumber: findCol(['mobile', 'mobilenumber'], 4),
    player1Name: findCol(['player1', 'player1name'], 5),
    player2Name: findCol(['player2', 'player2name'], 6),
    player3Name: findCol(['player3', 'player3name'], 7),
    player4Name: findCol(['player4', 'player4name'], 8),
    substituteName: findCol(['substitute', 'substitutename'], 9),
    paymentStatus: findCol(['paymentstatus', 'status'], 10),
    transactionId: findCol(['transactionid', 'utr'], 11),
    screenshotUrl: findCol(['screenshoturl'], 12),
    width: width,
  };
}

function getLastNonEmptyRow_(sheet, numCols) {
  var lastRow = sheet.getLastRow();
  if (lastRow <= 0) return 0;
  var cols = Math.max(numCols || REGISTRATION_HEADERS.length, 1);
  var values = sheet.getRange(1, 1, lastRow, cols).getValues();
  for (var r = values.length - 1; r >= 0; r--) {
    for (var c = 0; c < values[r].length; c++) {
      if (String(values[r][c] || '').trim() !== '') {
        return r + 1;
      }
    }
  }
  return 0;
}

function appendRegistrationRow_(sheet, rowValues) {
  var trueLastRow = getLastNonEmptyRow_(sheet, rowValues.length);
  var sheetLastRow = sheet.getLastRow();

  if (trueLastRow < sheetLastRow) {
    var targetRow = Math.max(trueLastRow + 1, 2);
    var range = sheet.getRange(targetRow, 1, 1, rowValues.length);
    range.setNumberFormat('@');
    range.setValues([rowValues]);
  } else {
    sheet.appendRow(rowValues);
    var appendedRow = sheet.getLastRow();
    sheet.getRange(appendedRow, 1, 1, rowValues.length).setNumberFormat('@');
    sheet.getRange(appendedRow, 1, 1, rowValues.length).setValues([rowValues]);
  }

  SpreadsheetApp.flush();
}

function getOrCreateSettingsSheet_() {
  var ss = getSpreadsheet_();
  var sheet = findSheetByName_(ss, SETTINGS_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(SETTINGS_SHEET);
    sheet.appendRow(['Key', 'Value']);
    sheet.appendRow(['upiId', '']);
    sheet.appendRow(['qrImageUrl', '']);
    sheet.appendRow(['updatedAt', '']);
    sheet.setFrozenRows(1);
    SpreadsheetApp.flush();
  }
  return sheet;
}

function getPaymentConfig_() {
  var sheet = getOrCreateSettingsSheet_();
  var values = sheet.getDataRange().getValues();
  var config = { upiId: '', qrImageUrl: '', updatedAt: '' };
  for (var i = 1; i < values.length; i++) {
    var k = String(values[i][0] || '').trim();
    var v = String(values[i][1] || '').trim();
    if (k === 'upiId' || k === 'qrImageUrl' || k === 'updatedAt') {
      config[k] = v;
    }
  }
  return config;
}

function setPaymentConfig_(upiId, qrImageUrl) {
  var sheet = getOrCreateSettingsSheet_();
  var values = sheet.getDataRange().getValues();
  var nowIso = new Date().toISOString();
  var nextValues = {
    upiId: String(upiId || '').trim(),
    qrImageUrl: String(qrImageUrl || '').trim(),
    updatedAt: nowIso,
  };
  var seen = {};
  for (var i = 1; i < values.length; i++) {
    var key = String(values[i][0] || '').trim();
    if (Object.prototype.hasOwnProperty.call(nextValues, key)) {
      sheet.getRange(i + 1, 2).setValue(nextValues[key]);
      seen[key] = true;
    }
  }
  Object.keys(nextValues).forEach(function (key) {
    if (!seen[key]) {
      sheet.appendRow([key, nextValues[key]]);
    }
  });
  SpreadsheetApp.flush();
  return nextValues;
}

function getOrCreateDriveFolder_() {
  var folders = DriveApp.getFoldersByName(DRIVE_FOLDER_NAME);
  if (folders.hasNext()) {
    return folders.next();
  }
  return DriveApp.createFolder(DRIVE_FOLDER_NAME);
}

function saveImageToDrive_(base64Data, mimeType, fileName) {
  var cleanBase64 = String(base64Data || '').replace(/^data:[^;]+;base64,/i, '').trim();
  if (!cleanBase64) {
    throw new Error('Payment screenshot image data is empty.');
  }

  var bytes = Utilities.base64Decode(cleanBase64);
  if (!bytes || !bytes.length) {
    throw new Error('Payment screenshot decoded to empty bytes.');
  }

  var blob = Utilities.newBlob(bytes, mimeType || 'image/png', fileName || 'screenshot.png');
  var folder = getOrCreateDriveFolder_();
  var file = folder.createFile(blob);

  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (shareErr) {
    try {
      Logger.log('Drive sharing warning: ' + shareErr);
    } catch (ignore) {}
  }

  var fileId = file.getId();
  return 'https://drive.google.com/thumbnail?id=' + encodeURIComponent(fileId) + '&sz=w1600';
}

function normalizeKey_(val) {
  return String(val || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function checkSecret_(providedSecret) {
  var expected = PropertiesService.getScriptProperties().getProperty('API_SECRET');
  if (!expected) return true;
  return String(providedSecret || '') === String(expected);
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function parsePostBody_(e) {
  if (!e) {
    throw new Error('doPost(e) must be invoked via Web App HTTP POST (run testAppendRegistration() inside the editor instead).');
  }
  if (e.postData && e.postData.contents) {
    return JSON.parse(e.postData.contents);
  }
  if (e.parameter && Object.keys(e.parameter).length > 0) {
    return e.parameter;
  }
  return {};
}

function listRegistrations_() {
  var sheet = getOrCreateRegistrationsSheet_();
  var cols = resolveColumnMap_(sheet);
  var lastRow = getLastNonEmptyRow_(sheet, cols.width);
  if (lastRow <= 1) return [];

  var rows = sheet.getRange(1, 1, lastRow, cols.width).getValues();
  var out = [];
  for (var i = rows.length - 1; i >= 1; i--) {
    var r = rows[i];
    if (!String(r[cols.registrationId] || '').trim() && !String(r[cols.teamName] || '').trim()) {
      continue;
    }
    out.push({
      registrationId: String(r[cols.registrationId] || ''),
      submittedAt: String(r[cols.submittedAt] || ''),
      teamName: String(r[cols.teamName] || ''),
      captainName: String(r[cols.captainName] || ''),
      mobileNumber: String(r[cols.mobileNumber] || ''),
      player1Name: String(r[cols.player1Name] || ''),
      player2Name: String(r[cols.player2Name] || ''),
      player3Name: String(r[cols.player3Name] || ''),
      player4Name: String(r[cols.player4Name] || ''),
      substituteName: String(r[cols.substituteName] || ''),
      paymentStatus: String(r[cols.paymentStatus] || 'Pending Verification'),
      transactionId: String(r[cols.transactionId] || ''),
      screenshotUrl: String(r[cols.screenshotUrl] || ''),
    });
  }
  return out;
}

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    var action = String(params.action || 'paymentConfig');

    if (action === 'health') {
      var sheet = getOrCreateRegistrationsSheet_();
      var cols = resolveColumnMap_(sheet);
      return jsonOut_({
        ok: true,
        spreadsheetName: getSpreadsheet_().getName(),
        registrationsTab: sheet.getName(),
        rows: Math.max(getLastNonEmptyRow_(sheet, cols.width) - 1, 0),
      });
    }

    if (action === 'paymentConfig') {
      return jsonOut_({ ok: true, config: getPaymentConfig_() });
    }

    if (action === 'listRegistrations') {
      if (!checkSecret_(params.secret)) {
        return jsonOut_({ ok: false, error: 'Unauthorized request.' });
      }
      return jsonOut_({ ok: true, registrations: listRegistrations_() });
    }

    return jsonOut_({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    return jsonOut_({ ok: false, error: err && err.message ? err.message : 'Apps Script error.' });
  }
}

function registerSquadInSheet_(body) {
  var sheet = getOrCreateRegistrationsSheet_();
  var cols = resolveColumnMap_(sheet);
  var lastRow = getLastNonEmptyRow_(sheet, cols.width);
  var data = lastRow > 1 ? sheet.getRange(1, 1, lastRow, cols.width).getValues() : [];

  var teamName = String(body.teamName || body.squadName || '').replace(/\s+/g, ' ').trim();
  var captainName = String(body.captainName || body.player1Name || body.player1 || '').trim();
  var mobileNumber = String(body.mobileNumber || body.mobile || body.player1Number || '').trim();
  var mobileNumber2 = String(body.mobileNumber2 || body.mobile2 || body.player2Number || '').trim();
  var player1Name = String(body.player1Name || body.player1 || '').trim();
  var player2Name = String(body.player2Name || body.player2 || '').trim();
  var player3Name = String(body.player3Name || body.player3 || '').trim();
  var player4Name = String(body.player4Name || body.player4 || '').trim();
  var substituteName = String(body.substituteName || body.substitute || '').trim();
  var transactionId = String(body.transactionId || '').trim();

  if (!teamName || !captainName || !mobileNumber || !player1Name || !player2Name || !player3Name || !player4Name) {
    return { ok: false, error: 'Missing required squad or captain fields.' };
  }

  var teamKey = normalizeKey_(teamName);
  var txKey = normalizeKey_(transactionId);

  for (var i = 1; i < data.length; i++) {
    if (normalizeKey_(data[i][cols.teamName]) === teamKey) {
      return {
        ok: false,
        code: 'DUPLICATE_TEAM',
        error: 'This team name is already registered for the tournament.',
      };
    }
    if (txKey && normalizeKey_(data[i][cols.transactionId]) === txKey) {
      return {
        ok: false,
        code: 'DUPLICATE_TRANSACTION',
        error: 'This Transaction ID has already been used for a registration.',
      };
    }
  }

  var regId = String(body.registrationId || ('LION-' + Date.now()));
  var submittedAt = String(body.submittedAt || new Date().toISOString());

  var screenshotUrl = String(body.screenshotUrl || '').trim();
  if (String(body.screenshotBase64 || '').trim()) {
    screenshotUrl = saveImageToDrive_(
      body.screenshotBase64,
      body.screenshotMimeType,
      regId + '_' + (body.screenshotFileName || 'payment.png')
    );
  }

  var mobileCell = mobileNumber2 ? (mobileNumber + ' / ' + mobileNumber2) : mobileNumber;

  var rowValues = new Array(cols.width).fill('');
  rowValues[cols.registrationId] = regId;
  rowValues[cols.submittedAt] = submittedAt;
  rowValues[cols.teamName] = teamName;
  rowValues[cols.captainName] = captainName;
  rowValues[cols.mobileNumber] = mobileCell;
  rowValues[cols.player1Name] = player1Name;
  rowValues[cols.player2Name] = player2Name;
  rowValues[cols.player3Name] = player3Name;
  rowValues[cols.player4Name] = player4Name;
  rowValues[cols.substituteName] = substituteName;
  rowValues[cols.paymentStatus] = 'Pending Verification';
  rowValues[cols.transactionId] = transactionId;
  rowValues[cols.screenshotUrl] = screenshotUrl;

  appendRegistrationRow_(sheet, rowValues);

  return {
    ok: true,
    registrationId: regId,
    submittedAt: submittedAt,
    paymentStatus: 'Pending Verification',
    screenshotUrl: screenshotUrl,
  };
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  var hasLock = false;
  try {
    var body = parsePostBody_(e);

    if (!checkSecret_(body.secret)) {
      return jsonOut_({ ok: false, error: 'Unauthorized request.' });
    }

    var action = String(body.action || '');

    if (action === 'listRegistrations') {
      return jsonOut_({ ok: true, registrations: listRegistrations_() });
    }

    if (action === 'register') {
      lock.waitLock(15000);
      hasLock = true;
      return jsonOut_(registerSquadInSheet_(body));
    }

    if (action === 'updateStatus') {
      lock.waitLock(15000);
      hasLock = true;
      var targetId = String(body.registrationId || '').trim();
      var nextStatus = String(body.paymentStatus || '').trim();
      if (ALLOWED_STATUSES.indexOf(nextStatus) === -1) {
        return jsonOut_({ ok: false, error: 'Invalid payment status.' });
      }
      var regSheet = getOrCreateRegistrationsSheet_();
      var cols = resolveColumnMap_(regSheet);
      var lastRow = getLastNonEmptyRow_(regSheet, cols.width);
      if (lastRow <= 1) {
        return jsonOut_({ ok: false, error: 'Registration ID not found.' });
      }
      var rows = regSheet.getRange(1, 1, lastRow, cols.width).getValues();
      for (var rIdx = 1; rIdx < rows.length; rIdx++) {
        if (String(rows[rIdx][cols.registrationId] || '').trim() === targetId) {
          regSheet.getRange(rIdx + 1, cols.paymentStatus + 1).setValue(nextStatus);
          SpreadsheetApp.flush();
          return jsonOut_({ ok: true, registrationId: targetId, paymentStatus: nextStatus });
        }
      }
      return jsonOut_({ ok: false, error: 'Registration ID not found.' });
    }

    if (action === 'updatePaymentConfig') {
      lock.waitLock(15000);
      hasLock = true;
      var qrUrl = String(body.qrImageUrl || '').trim();
      if (String(body.qrImageBase64 || '').trim()) {
        qrUrl = saveImageToDrive_(
          body.qrImageBase64,
          body.qrImageMimeType || 'image/png',
          'upi-qr-' + Date.now() + '.png'
        );
      }
      var updated = setPaymentConfig_(body.upiId || '', qrUrl);
      return jsonOut_({ ok: true, config: updated });
    }

    return jsonOut_({ ok: false, error: 'Unknown action.' });
  } catch (err) {
    return jsonOut_({ ok: false, error: err && err.message ? err.message : 'Server error.' });
  } finally {
    if (hasLock) {
      try {
        lock.releaseLock();
      } catch (ignore) {}
    }
  }
}

/**
 * Run this function manually once from the Apps Script Editor to:
 * 1) Authorize Sheets + Drive permissions, and
 * 2) Verify saving into your existing spreadsheet & Registrations tab.
 */
function testAppendRegistration() {
  var result = registerSquadInSheet_({
    registrationId: 'LION-TEST-' + Date.now(),
    submittedAt: new Date().toISOString(),
    teamName: 'Test Squad ' + Math.floor(Math.random() * 10000),
    captainName: 'Test Captain',
    mobileNumber: '9876543210',
    player1Name: 'Player One',
    player2Name: 'Player Two',
    player3Name: 'Player Three',
    player4Name: 'Player Four',
    substituteName: '',
    transactionId: 'TESTUTR' + Date.now(),
    screenshotUrl: '',
  });
  Logger.log(JSON.stringify(result));
  return result;
}
