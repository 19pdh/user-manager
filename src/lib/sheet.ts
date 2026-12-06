import { RESPONSE_SHEET } from "../config";

export function getSheet(): GoogleAppsScript.Spreadsheet.Sheet {
  const sheet =
    SpreadsheetApp.getActiveSpreadsheet().getSheetByName(RESPONSE_SHEET);
  if (!sheet) {
    throw new Error(`Couldn't get the current sheet`);
  }
  return sheet;
}

/**
 * Reads only the header row (not the whole data range)
 */
function getHeaders(sheet: GoogleAppsScript.Spreadsheet.Sheet): string[] {
  return sheet.getRange(1, 1, 1, sheet.getLastColumn()).getDisplayValues()[0];
}

function getColumnIndex(
  sheet: GoogleAppsScript.Spreadsheet.Sheet,
  label: string
): number {
  const columnIndex = getHeaders(sheet).indexOf(label);
  if (columnIndex == -1) {
    throw new Error(`The label ${label} was not found in document`);
  }
  return columnIndex;
}

/**
 * Returns the values of one column, from the header row down to the last row with data.
 * Index i is sheet row i + 1, so index 0 is the header.
 */
export function getColumnValues(
  sheet: GoogleAppsScript.Spreadsheet.Sheet,
  label: string
): any[] {
  const column = getColumnIndex(sheet, label) + 1;
  const lastRow = Math.max(sheet.getLastRow(), 1);
  return sheet
    .getRange(1, column, lastRow, 1)
    .getValues()
    .map(([v]: any[]) => v);
}

export function labelToColumnLetter(
  sheet: GoogleAppsScript.Spreadsheet.Sheet,
  label: string
): string {
  return String.fromCharCode(65 + getColumnIndex(sheet, label));
}

export function getField(
  sheet: GoogleAppsScript.Spreadsheet.Sheet,
  rowNumber: number,
  label: string
): any {
  return sheet
    .getRange(rowNumber, getColumnIndex(sheet, label) + 1)
    .getValue();
}

export function getRow(
  sheet: GoogleAppsScript.Spreadsheet.Sheet,
  rowNumber: number
) {
  const headers = getHeaders(sheet);
  // Read the whole row in one call instead of cell by cell
  const [values] = sheet
    .getRange(rowNumber, 1, 1, headers.length)
    .getValues();
  let row: { [key: string]: any } = {};
  for (let i = 0; i < headers.length; i++) {
    row[headers[i]] = values[i];
  }
  return row;
}

export function updateRow(
  sheet: GoogleAppsScript.Spreadsheet.Sheet,
  rowNumber: number,
  entry: { [key: string]: any }
) {
  const headers = getHeaders(sheet);
  for (let key of Object.keys(entry)) {
    const columnIndex = headers.indexOf(key);
    if (columnIndex == -1) {
      throw new Error(`The label ${key} was not found in document`);
    }
    sheet.getRange(rowNumber, columnIndex + 1).setValue(entry[key]);
  }
}
