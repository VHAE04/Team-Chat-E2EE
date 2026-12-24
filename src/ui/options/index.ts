import { callBackground } from '../../shared/rpc';
import { listenForStateChanges } from './kit';
import { startOptionsPage } from './page';

void startOptionsPage({ call: callBackground, onStateChanged: listenForStateChanges });
