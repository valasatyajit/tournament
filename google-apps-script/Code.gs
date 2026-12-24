/**
 * Google Apps Script Web App backend for Lion eSports | New Year Cup 2027
 *
 * Sheet columns (strictly 5 columns, no passwords):
 *   1. Registration Number
 *   2. Full Name
 *   3. Email Address
 *   4. Mobile Number
 *   5. Registration Date and Time
 *
 * Setup:
 * 1. Open your Google Sheet -> Extensions -> Apps Script.
 * 2. Paste this file into Code.gs.
 * 3. Optional (recommended): In Project Settings -> Script Properties, add:
 *      APPS_SCRIPT_SECRET = <your-random-secret>
 * 4. Click Deploy -> New deployment -> Web app:
 *      - Execute as: Me
 *      - Who has access: Anyone
 * 5. Copy the Web App URL into GOOGLE_APPS_SCRIPT_URL in AI Studio Secrets.
 */

var SHEET_NAME = 'Registrations';
var HEADERS = [
  'Registration Number',
  'Full Name',
  'Email Address',
  'Mobile Number',
  'Registration Date and Time',
];

function getOrCreateSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.getSheets()[0] || ss.insertSheet(SHEET_NAME);
    if (sheet.getName() !== SHEET_NAME && sheet.getLastRow() === 0) {
      sheet.setName(SHEET_NAME);
    }
  }

  if (sheet.getLastRow() === 0) {
    sheet.appendRow(HEADERS);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
  }
  return sheet;
}

function jsonResponse_(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function verifySecret_(providedSecret) {
  var expected = PropertiesService.getScriptProperties().getProperty('APPS_SCRIPT_SECRET');
  if (!expected) {
    return true;
  }
  return String(providedSecret || '') === String(expected);
}

function normalizeEmail_(email) {
  return String(email || '').trim().toLowerCase();
}

function normalizeMobile_(mobile) {
  var digits = String(mobile || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.indexOf('91') === 0) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.indexOf('0') === 0) {
    return digits.slice(1);
  }
  return digits;
}

function formatRegNumber_(seq) {
  var padded = ('0000' + seq).slice(-4);
  return 'LEC-2027-' + padded;
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (!verifySecret_(body.secret)) {
      return jsonResponse_({ ok: false, error: 'Unauthorized request.' });
    }

    var action = body.action || 'register';

    if (action === 'list') {
      var listSheet = getOrCreateSheet_();
      var lastRow = listSheet.getLastRow();
      if (lastRow <= 1) {
        return jsonResponse_({ ok: true, registrations: [] });
      }
      var values = listSheet.getRange(2, 1, lastRow - 1, 5).getValues();
      var registrations = values
        .filter(function (row) {
          return String(row[1] || '').trim() !== '' || String(row[3] || '').trim() !== '';
        })
        .map(function (row) {
          return {
            registrationNumber: String(row[0] || ''),
            fullName: String(row[1] || ''),
            mobileNumber: String(row[3] || ''),
            registeredAt: row[4] ? String(row[4]) : '',
          };
        });
      return jsonResponse_({ ok: true, registrations: registrations });
    }

    if (action === 'register') {
      lock.waitLock(10000);
      var sheet = getOrCreateSheet_();

      var fullName = String(body.fullName || '').trim();
      var email = normalizeEmail_(body.email);
      var mobileNumber = normalizeMobile_(body.mobileNumber);

      if (!fullName || !email || !/^[6-9][0-9]{9}$/.test(mobileNumber)) {
        return jsonResponse_({ ok: false, error: 'Invalid registration details.' });
      }

      var existingLastRow = sheet.getLastRow();
      var existingCount = Math.max(0, existingLastRow - 1);

      if (existingLastRow > 1) {
        var existingRows = sheet.getRange(2, 1, existingLastRow - 1, 5).getValues();
        for (var i = 0; i < existingRows.length; i++) {
          var rowEmail = normalizeEmail_(existingRows[i][2]);
          var rowMobile = normalizeMobile_(existingRows[i][3]);
          if (rowEmail === email || rowMobile === mobileNumber) {
            return jsonResponse_({
              ok: false,
              duplicate: true,
              error: 'A registration with this email address or mobile number already exists.',
            });
          }
        }
      }

      var regNumber = formatRegNumber_(existingCount + 1);
      var timestamp = Utilities.formatDate(
        new Date(),
        Session.getScriptTimeZone() || 'Asia/Kolkata',
        'yyyy-MM-dd HH:mm:ss z'
      );

      sheet.appendRow([regNumber, fullName, email, mobileNumber, timestamp]);

      return jsonResponse_({
        ok: true,
        registration: {
          registrationNumber: regNumber,
          fullName: fullName,
          email: email,
          mobileNumber: mobileNumber,
          registeredAt: timestamp,
        },
      });
    }

    return jsonResponse_({ ok: false, error: 'Unsupported action.' });
  } catch (err) {
    return jsonResponse_({ ok: false, error: err && err.message ? err.message : 'Apps Script error.' });
  } finally {
    try {
      lock.releaseLock();
    } catch (_e) {}
  }
}
