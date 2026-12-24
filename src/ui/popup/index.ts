import { callBackground } from '../../shared/rpc';
import { listenForStateChanges } from '../options/kit';
import { startPopup } from './page';

void startPopup({ call: callBackground, onStateChanged: listenForStateChanges });
