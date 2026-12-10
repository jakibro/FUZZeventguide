/* Where friends' "Flag a problem" notes go. Leave empty until the Google Form is set up.
   form:  the form's formResponse address, e.g. https://docs.google.com/forms/d/e/XXXX/formResponse
   fields: the form's entry ids, one per question, e.g. { note: 'entry.123', screen: 'entry.456', pin: 'entry.789', city: 'entry.111', ver: 'entry.222', name: 'entry.333' }
   sheetCsv: the Google Sheet's "Published to the web" CSV address (File > Share > Publish to web > responses sheet > CSV), which Backstage reads. */
window.FUZZ_FEEDBACK = { form: '', fields: {}, sheetCsv: '' };
