'use strict';

const { userFromRequest, publicUser } = require('../../lib/session');

function currentUser(req) {
  return publicUser(userFromRequest(req));
}

module.exports = { currentUser };
