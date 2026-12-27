import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadCodeGs({
  spreadsheetId = 'existing-sheet-123',
  existingRows = [],
  tabName = 'Registrations',
  preformattedEmptyRows = 0,
  driveShareShouldThrow = false,
} = {}) {
  const sheets = new Map();

  function makeSheet(name, initialRows = [], extraBlankRows = 0) {
    const grid = initialRows.map((r) => [...r]);
    for (let i = 0; i < extraBlankRows; i++) {
      grid.push(new Array(13).fill(''));
    }
    let frozenRows = 0;

    return {
      getName: () => name,
      setFrozenRows: (n) => {
        frozenRows = n;
      },
      getFrozenRows: () => frozenRows,
      getLastRow: () => grid.length,
      getLastColumn: () =>
        grid.reduce((max, row) => Math.max(max, row.length), 0),
      appendRow: (row) => {
        grid.push([...row]);
      },
      getDataRange: () => ({
        getValues: () => grid.map((r) => [...r]),
      }),
      getRange: (row, col, numRows = 1, numCols = 1) => ({
        getValues: () => {
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const src = grid[row - 1 + r] || [];
            const slice = [];
            for (let c = 0; c < numCols; c++) {
              slice.push(src[col - 1 + c] ?? '');
            }
            out.push(slice);
          }
          return out;
        },
        setNumberFormat: () => ({}),
        setValues: (vals) => {
          for (let r = 0; r < numRows; r++) {
            while (grid.length < row - 1 + r + 1) grid.push([]);
            const target = grid[row - 1 + r];
            for (let c = 0; c < numCols; c++) {
              target[col - 1 + c] = vals[r][c];
            }
          }
        },
        setValue: (val) => {
          while (grid.length < row) grid.push([]);
          grid[row - 1][col - 1] = val;
        },
      }),
      _grid: grid,
    };
  }

  sheets.set(tabName, makeSheet(tabName, existingRows, preformattedEmptyRows));

  const spreadsheet = {
    getName: () => 'Lion eSports Existing Sheet',
    getSheetByName: (name) => sheets.get(name) || null,
    getSheets: () => Array.from(sheets.values()),
    insertSheet: (name) => {
      const s = makeSheet(name, []);
      sheets.set(name, s);
      return s;
    },
  };

  let lockHeld = false;
  const props = new Map();
  if (spreadsheetId) props.set('SHEET_ID', spreadsheetId);

  const sandbox = {
    console,
    Logger: { log: () => {} },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => props.get(k) || null,
      }),
    },
    SpreadsheetApp: {
      openById: (id) => {
        if (id !== spreadsheetId) throw new Error('Not found');
        return spreadsheet;
      },
      getActiveSpreadsheet: () => null,
      flush: () => {},
    },
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' },
      Permission: { VIEW: 'VIEW' },
      getFoldersByName: () => ({
        hasNext: () => true,
        next: () => ({
          createFile: () => ({
            getId: () => 'drive_file_123',
            setSharing: () => {
              if (driveShareShouldThrow) {
                throw new Error('Workspace domain restricts external sharing');
              }
            },
          }),
        }),
      }),
      createFolder: () => ({
        createFile: () => ({
          getId: () => 'drive_file_123',
          setSharing: () => {},
        }),
      }),
    },
    Utilities: {
      base64Decode: (b64) => Buffer.from(b64, 'base64'),
      newBlob: (bytes, mime, name) => ({ bytes, mime, name }),
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => {
          lockHeld = true;
        },
        releaseLock: () => {
          lockHeld = false;
        },
      }),
    },
    ContentService: {
      MimeType: { JSON: 'JSON' },
      createTextOutput: (txt) => ({
        setMimeType: () => txt,
      }),
    },
  };

  const source = fs.readFileSync(
    path.resolve('google-apps-script/Code.gs'),
    'utf8'
  );
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox);

  return {
    sandbox,
    sheets,
    isLockHeld: () => lockHeld,
  };
}

test('Code.gs appends to existing Registrations tab even with pre-formatted blank rows and handles Drive sharing restrictions', () => {
  const headers = [
    'Registration ID',
    'Date & Time',
    'Team Name',
    'Captain Name',
    'Mobile Number',
    'Player 1',
    'Player 2',
    'Player 3',
    'Player 4',
    'Substitute',
    'Payment Status',
    'Transaction ID',
    'Screenshot URL',
  ];

  const env = loadCodeGs({
    existingRows: [headers],
    tabName: 'Registrations ',
    preformattedEmptyRows: 50,
    driveShareShouldThrow: true,
  });

  const postRes = JSON.parse(
    env.sandbox.doPost({
      postData: {
        contents: JSON.stringify({
          action: 'register',
          registrationId: 'LION-TEST-001',
          submittedAt: '2027-01-01T10:00:00.000Z',
          teamName: 'Alpha Lions',
          captainName: 'Aarav Patel',
          mobileNumber: '9876543210',
          player1Name: 'Aarav Patel',
          player2Name: 'Rohan_OP',
          player3Name: 'Kabir Joshi',
          player4Name: 'Dev Mehta',
          substituteName: 'Nikhil Rao',
          transactionId: '412987654321',
          screenshotBase64: 'aGVsbG8=',
          screenshotMimeType: 'image/png',
          screenshotFileName: 'pay.png',
        }),
      },
    })
  );

  assert.equal(postRes.ok, true);
  assert.equal(postRes.registrationId, 'LION-TEST-001');
  assert.equal(postRes.paymentStatus, 'Pending Verification');
  assert.equal(env.isLockHeld(), false);

  const regGrid = env.sheets.get('Registrations ')._grid;
  // Written to row index 1 (Sheet row 2), NOT pushed to row 52!
  assert.equal(regGrid[1][0], 'LION-TEST-001');
  assert.equal(regGrid[1][2], 'Alpha Lions');
  assert.equal(regGrid[1][10], 'Pending Verification');
  assert.equal(regGrid[1][11], '412987654321');
  assert.match(regGrid[1][12], /drive\.google\.com\/thumbnail\?id=drive_file_123/);

  // Duplicate team must be rejected
  const dupRes = JSON.parse(
    env.sandbox.doPost({
      postData: {
        contents: JSON.stringify({
          action: 'register',
          teamName: '  alpha lions ',
          captainName: 'Someone',
          mobileNumber: '9876543211',
          player1Name: 'P1',
          player2Name: 'P2',
          player3Name: 'P3',
          player4Name: 'P4',
          transactionId: '999888777666',
        }),
      },
    })
  );
  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.code, 'DUPLICATE_TEAM');

  // Health check and testAppendRegistration both work cleanly
  const health = JSON.parse(
    env.sandbox.doGet({ parameter: { action: 'health' } })
  );
  assert.equal(health.ok, true);
  assert.equal(health.rows, 1);

  const editorTest = env.sandbox.testAppendRegistration();
  assert.equal(editorTest.ok, true);
  assert.equal(regGrid[2][10], 'Pending Verification');
});

test('Code.gs automatically writes to Sheet1 when existing spreadsheet has RegistrationID..ScreenshotURL headers', () => {
  const attachedHeaders = [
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

  const env = loadCodeGs({
    existingRows: [attachedHeaders],
    tabName: 'Sheet1',
  });

  const res = JSON.parse(
    env.sandbox.doPost({
      postData: {
        contents: JSON.stringify({
          action: 'register',
          registrationId: 'LION-SHEET1-99',
          submittedAt: '2027-01-01T11:00:00.000Z',
          teamName: 'Sheet1 Warriors',
          captainName: 'Vikram Singh',
          mobileNumber: '9876500000',
          player1Name: 'Vikram Singh',
          player2Name: 'Rohan_OP',
          player3Name: 'Kabir',
          player4Name: 'Dev',
          substituteName: '',
          transactionId: 'UTR777666555',
          screenshotUrl: '',
        }),
      },
    })
  );

  assert.equal(res.ok, true);
  assert.equal(env.sheets.has('Registrations'), false);
  const grid = env.sheets.get('Sheet1')._grid;
  assert.equal(grid[1][0], 'LION-SHEET1-99');
  assert.equal(grid[1][2], 'Sheet1 Warriors');
  assert.equal(grid[1][4], '9876500000');
  assert.equal(grid[1][10], 'Pending Verification');
  assert.equal(grid[1][11], 'UTR777666555');

  const health = JSON.parse(
    env.sandbox.doGet({ parameter: { action: 'health' } })
  );
  assert.equal(health.registrationsTab, 'Sheet1');
  assert.equal(health.rows, 1);
});

