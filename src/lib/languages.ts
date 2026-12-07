import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import css from 'highlight.js/lib/languages/css';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdown from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('css', css);
hljs.registerLanguage('go', go);
hljs.registerLanguage('java', java);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('markdown', markdown);
hljs.registerLanguage('python', python);
hljs.registerLanguage('rust', rust);
hljs.registerLanguage('sql', sql);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('xml', xml);
hljs.registerLanguage('yaml', yaml);

export interface LanguageOption {
  id: string;
  label: string;
  ext: string;
}

export const LANGUAGES: LanguageOption[] = [
  { id: 'auto', label: 'Auto-detect', ext: 'txt' },
  { id: 'plaintext', label: 'Plain Text', ext: 'txt' },
  { id: 'typescript', label: 'TypeScript', ext: 'ts' },
  { id: 'javascript', label: 'JavaScript', ext: 'js' },
  { id: 'python', label: 'Python', ext: 'py' },
  { id: 'bash', label: 'Bash / Shell', ext: 'sh' },
  { id: 'json', label: 'JSON', ext: 'json' },
  { id: 'sql', label: 'SQL', ext: 'sql' },
  { id: 'xml', label: 'HTML / XML', ext: 'html' },
  { id: 'css', label: 'CSS', ext: 'css' },
  { id: 'go', label: 'Go', ext: 'go' },
  { id: 'rust', label: 'Rust', ext: 'rs' },
  { id: 'java', label: 'Java', ext: 'java' },
  { id: 'yaml', label: 'YAML', ext: 'yml' },
  { id: 'markdown', label: 'Markdown', ext: 'md' },
];

const SUPPORTED_IDS = new Set(
  LANGUAGES.filter((l) => l.id !== 'auto' && l.id !== 'plaintext').map((l) => l.id)
);

/**
 * Infers a sensible language ID from content (fast heuristics + highlightAuto fallback).
 */
export function detectLanguage(content: string): string {
  const sample = content.trim();
  if (!sample) return 'plaintext';

  if (
    (sample.startsWith('{') && sample.endsWith('}')) ||
    (sample.startsWith('[') && sample.endsWith(']'))
  ) {
    try {
      JSON.parse(sample);
      return 'json';
    } catch {
      // Not valid JSON, continue detection
    }
  }

  if (/^#!\/.*(ba)?sh/m.test(sample)) return 'bash';
  if (/^\s*(SELECT|INSERT|UPDATE|DELETE|CREATE|ALTER|WITH)\s+/im.test(sample)) return 'sql';
  if (/^\s*(<!DOCTYPE|<html|<div|<svg|<head)/im.test(sample)) return 'xml';

  const result = hljs.highlightAuto(sample.slice(0, 4000), Array.from(SUPPORTED_IDS));
  if (result.language && result.relevance >= 5) {
    return result.language;
  }

  return 'plaintext';
}

export function highlightCode(content: string, language: string): string {
  const resolved = language === 'auto' ? detectLanguage(content) : language;
  if (resolved !== 'plaintext' && hljs.getLanguage(resolved)) {
    return hljs.highlight(content, { language: resolved }).value;
  }
  return escapeHtml(content);
}

export function getLanguageLabel(id: string): string {
  return LANGUAGES.find((l) => l.id === id)?.label ?? id;
}

export function getFileExtension(id: string): string {
  return LANGUAGES.find((l) => l.id === id)?.ext ?? 'txt';
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
