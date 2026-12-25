# SplitStay demo site

A copy of SplitStay that runs entirely in the browser, for GitHub Pages. Rooms and prices are invented,
emails are only listed on the staff page, and requests are saved in the visitor's own browser.

Open `index.html` for guests and `staff.html` for hotel staff. There is no password, so do not use real
guest details. The real system (the Python app in the main project) is needed for live PMS data,
shared requests, payment and real email.

The search logic is a JavaScript copy of the Python engine. If one changes, change the other and run `pytest`.
