import { getSheet, getRow } from "../lib/sheet";
import { approveRequest } from "../lib/approval";
import { MANAGER_MAIL, ADMIN_MAIL } from "../config";
import { notifySuperior } from "./formHandler";

export function onEdit({
  user,
  value,
  range,
}: GoogleAppsScript.Events.SheetsOnEdit) {
  console.info(`[onEdit] Processing edit event, value: ${value}`);

  const column = range.getColumn();
  const row = range.getRow();
  if (column != 1) {
    return;
  }

  const email = user.getEmail();
  if (email != MANAGER_MAIL && email != ADMIN_MAIL) {
    return;
  }

  if (value === "Oczekiwanie na opiekuna") {
    const sheet = getSheet();
    const data = getRow(sheet, row);
    if (data.troupName) {
      notifySuperior(
        data.superiorEmail,
        data.troupName,
        "",
        data.primaryEmail
      );
    } else {
      notifySuperior(
        data.superiorEmail,
        data.name,
        data.surname,
        data.primaryEmail
      );
    }
    return;
  }

  if (value != "Zatwierdzono") {
    return;
  }

  console.info("[onEdit] Processing edit event 'Zatwierdzono'");
  approveRequest(getSheet(), row);
}
