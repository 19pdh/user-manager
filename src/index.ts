import { onFormSubmit } from "./handlers/formHandler";
import { doPost } from "./handlers/httpHandler";
import { onEdit } from "./handlers/editHandler";
import { freshCleanup } from "./handlers/cleanupHandler";
import { autoApprove } from "./handlers/autoApproveHandler";
import { setupTriggers } from "./handlers/triggerHandler";
import { onOpen, groupUpdateHandler } from "./handlers/groupUpdateHandler";
import {
  oldCleanup,
  scheduleForDeactivation,
} from "./handlers/deactivationHandler";

// tslint:disable-next-line:no-unused-variable
const userManagerHandlers = {
  // send emails after form submit
  onFormSubmit,
  // HTTP request handler - superior confirmation
  doPost,
  // Google Sheets onEdit handler - user creation
  onEdit,
  // CRON job - remove non-activated users
  freshCleanup,
  // CRON job - approve requests confirmed by superior at least 24h ago
  autoApprove,
  // Run once per script - registers daily triggers (autoApprove)
  setupTriggers,
  // Google Sheets onOpen handler - update leaders group
  onOpen,
  groupUpdateHandler,
  // CRON job - remove users scheduled for deactivation
  oldCleanup,
  // CRON job - schedule users for deactivation
  scheduleForDeactivation,
};
