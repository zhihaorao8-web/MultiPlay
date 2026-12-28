// Opt-in desktop preload only. It installs no delivery transport or platform permissions.
import { attachOwnerWitness } from './mobile.js';
import { ownerDialog } from './mobile-dialog.js';

attachOwnerWitness(ownerDialog);
