import { describe, expect, it } from 'vitest';
import { emailHtml } from '../src/providers';

describe('Habillage des e-mails', () => {
  it('garde tout le texte, échappe le HTML et rend les liens cliquables', () => {
    const html = emailHtml({ subject: 'Code <VOTALLY>', text: 'Votre code : 123456\nValable 10 minutes.\n\nLien : https://votally.test/a?b=1&c=2.\n<script>x</script>' });
    expect(html).toContain('123456<br>Valable 10 minutes.');
    expect(html).toContain('<a href="https://votally.test/a?b=1&amp;c=2"');
    expect(html).toContain('Code &lt;VOTALLY&gt;');
    expect(html).not.toContain('<script>');
  });
});
