#!/bin/sh
####################################################################################################
# This script is used to replace template variables in the built JavaScript files
# with the values from Docker environment variables
# 
# Template variable that will be replaced:
# TEMPLATE_VITE_CONFIG_SERVICE_URL -> VITE_CONFIG_SERVICE_URL
#
# Example environment variable:
# VITE_CONFIG_SERVICE_URL='http://config-service:3001'
#
# It also writes the nginx security headers from their template, adding the config service origin
# and the optional CSP_CONNECT_SRC sources to the Content Security Policy's connect-src.
####################################################################################################
# Where the image keeps the app and the nginx snippets (a test points these at a temporary folder)
HTML_DIR=${STARTUP_HTML_DIR:-/usr/share/nginx/html}
SNIPPETS_DIR=${STARTUP_SNIPPETS_DIR:-/etc/nginx/snippets}

# Check if the environment variable is set
if [ -z "$VITE_CONFIG_SERVICE_URL" ]; then
  echo "VITE_CONFIG_SERVICE_URL is not set"
  exit 1
fi

echo "Looking for JavaScript files in the build output..."

# Find ALL JS files that contain the template variable and replace in each
FILES_WITH_TEMPLATE=$(grep -l "TEMPLATE_VITE_CONFIG_SERVICE_URL" "$HTML_DIR"/assets/*.js 2>/dev/null)

if [ -z "$FILES_WITH_TEMPLATE" ]; then
  echo "No files found containing TEMPLATE_VITE_CONFIG_SERVICE_URL"
else
  echo "VITE_CONFIG_SERVICE_URL=$VITE_CONFIG_SERVICE_URL"
  
  for FILE in $FILES_WITH_TEMPLATE; do
    echo "Replacing in: $FILE"
    sed -i "s|TEMPLATE_VITE_CONFIG_SERVICE_URL|$VITE_CONFIG_SERVICE_URL|g" "$FILE"
  done
fi

# Let the browser reach the config service and any CSP_CONNECT_SRC hosts (connect-src in the CSP)
CONFIG_SERVICE_ORIGIN=$(printf '%s' "$VITE_CONFIG_SERVICE_URL" | sed -nE 's|^(https?://[^/?#]+).*|\1|p')
case "$CSP_CONNECT_SRC" in
  *[\"\;\#\&\\]*)
    echo "CSP_CONNECT_SRC may only hold space-separated sources, e.g. https://red5.example.com wss://red5.example.com"
    exit 1
    ;;
esac
sed "s#connect-src 'self'#connect-src 'self' $CONFIG_SERVICE_ORIGIN $CSP_CONNECT_SRC#" \
  "$SNIPPETS_DIR/security-headers.conf.template" > "$SNIPPETS_DIR/security-headers.conf"
echo "CSP connect-src adds: $CONFIG_SERVICE_ORIGIN $CSP_CONNECT_SRC"

# Verify no templates remain
REMAINING=$(grep -l "TEMPLATE_" "$HTML_DIR"/assets/*.js 2>/dev/null)
if [ -n "$REMAINING" ]; then
  echo "WARNING: Some TEMPLATE_ variables not replaced in:"
  echo "$REMAINING"
  exit 1
else
  echo "All variables are replaced successfully"
fi

echo "Startup script finished successfully"
echo "Start Nginx"
nginx -g 'daemon off;'