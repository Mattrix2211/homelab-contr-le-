import js from '@eslint/js';
import ts from 'typescript-eslint';
export default [
 { ignores: ['**/dist/**', '**/node_modules/**'] },
 { files: ['**/*.ts', '**/*.tsx'], languageOptions: { parser: ts.parser, parserOptions: { ecmaFeatures: { jsx: true } } }, plugins: { '@typescript-eslint': ts.plugin }, rules: {
   'no-debugger': 'error', 'no-constant-condition': 'error', 'no-unreachable': 'error', 'no-dupe-args': 'error', 'no-duplicate-case': 'error', 'valid-typeof': 'error', 'constructor-super': 'error'
 } },
 { files: ['tests/**/*.js'], ...js.configs.recommended, languageOptions: { globals: { process: 'readonly', console: 'readonly', fetch: 'readonly', URL: 'readonly' } } }
];
