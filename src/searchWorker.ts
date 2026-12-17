import { find, type Query } from './search';

self.onmessage = (event: MessageEvent<Query>) => {
  self.postMessage(find(event.data));
};
