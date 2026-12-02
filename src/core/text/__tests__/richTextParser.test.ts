import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RichMathText, compileSafeKatexHtml } from '../../../components/RichMathText.tsx';
import { parseInlineSegments, parseRichTextBlocks } from '../richTextParser.ts';

describe('richTextParser & RichMathText', () => {
  it('parses inline math, block math, bold+math, lists, blockquotes, and guards currency prices', () => {
    const sample = [
      '### 解题推导',
      '',
      '由 **勾股定理 $a^2 + b^2 = c^2$** 可知，价格 $10 and $20 不是公式，escaped \\$100 也不是，而 \\(AH = 6\\) 与 `code $x$` 准确识别。',
      '',
      '$$',
      'AH = \\frac{AB}{\\sqrt{2}} = 6',
      '$$',
      '',
      '- 第一步：确定垂足 $H$',
      '- 第二步：求得 $AH = 6$',
      '',
      '> 总结：利用等腰直角三角形性质。',
    ].join('\n');

    const blocks = parseRichTextBlocks(sample);
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'math-block',
      'list',
      'blockquote',
    ]);

    const mathBlock = blocks[2]!;
    expect(mathBlock.type === 'math-block' && mathBlock.tex).toBe(
      'AH = \\frac{AB}{\\sqrt{2}} = 6',
    );

    const para = blocks[1]!;
    expect(para.type).toBe('paragraph');
    if (para.type === 'paragraph') {
      const boldSeg = para.inlines.find((s) => s.type === 'bold');
      expect(boldSeg).toBeDefined();
      if (boldSeg && boldSeg.type === 'bold') {
        expect(boldSeg.children.some((c) => c.type === 'inline-math')).toBe(true);
      }
      const inlineMaths = para.inlines.filter((s) => s.type === 'inline-math');
      expect(inlineMaths).toHaveLength(1);
      expect(inlineMaths[0]).toMatchObject({ tex: 'AH = 6' });

      const codeSeg = para.inlines.find((s) => s.type === 'code');
      expect(codeSeg).toMatchObject({ content: 'code $x$' });
    }
  });

  it('renders KaTeX HTML for valid LaTeX, escapes raw HTML/scripts, and degrades cleanly on malformed TeX', () => {
    const validInline = compileSafeKatexHtml('\\frac{\\sqrt{3}}{2}', false);
    expect(validInline).not.toBeNull();
    expect(validInline).toContain('class="katex"');

    // Invalid TeX triggers fail-closed fallback instead of crashing
    expect(compileSafeKatexHtml('\\frac{unclosed', false)).toBeNull();
    // Trust-restricted URL injection command degrades cleanly under trust: false
    expect(compileSafeKatexHtml('\\href{javascript:alert(1)}{click}', false)).toBeNull();

    const html = renderToStaticMarkup(
      createElement(RichMathText, {
        text: [
          '正常公式 $x^2 + y^2 = 25$，恶意脚本 <script>alert(1)</script><img src=x onerror=alert(2)>，错误公式 $\\frac{unclosed$。',
          '',
          '$$',
          '\\invalidMacroXYZ{123}',
          '$$',
        ].join('\n'),
      }),
    );

    expect(html).toContain('data-testid="rich-math-inline"');
    expect(html).toContain('class="katex"');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img ');
    expect(html).toContain('data-testid="rich-math-fallback"');
    expect(html).toContain('$\\frac{unclosed$');
    expect(html).toContain('\\invalidMacroXYZ{123}');
  });

  it('handles soft newlines inside single paragraphs cleanly', () => {
    const segs = parseInlineSegments('第一行 $a=1$\n第二行 **加粗**');
    expect(segs.some((s) => s.type === 'break')).toBe(true);
    expect(segs.some((s) => s.type === 'inline-math')).toBe(true);
    expect(segs.some((s) => s.type === 'bold')).toBe(true);
  });
});
