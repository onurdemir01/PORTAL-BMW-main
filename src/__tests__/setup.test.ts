import { describe, it, expect } from 'vitest';

describe('Vitest kurulum doğrulama', () => {
  it('jsdom ve jest-dom eşleştiricileri yüklü', () => {
    const kutu = document.createElement('div');
    document.body.append(kutu);
    expect(kutu).toBeInTheDocument();
    expect(kutu).toBeEmptyDOMElement();
    kutu.remove();
    expect(kutu).not.toBeInTheDocument();
  });
});
