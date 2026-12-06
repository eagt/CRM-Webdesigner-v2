# Font fixture

`test-font.woff2` is a real, valid woff2 file (Geist, latin subset, SIL Open Font License 1.1, copied from Next.js's dev overlay). The export's end-to-end test serves it in place of the Google files, so the browser decodes a real font without any request to Google. It is never shipped in a package.
