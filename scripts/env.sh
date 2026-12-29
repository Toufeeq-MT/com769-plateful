# shared settings for Cloud Shell, no secrets in here
# load with: source <(curl -s https://raw.githubusercontent.com/Toufeeq-MT/com769-plateful/main/scripts/env.sh)
az account set --subscription "Azure for Students"
export RG=rg-plateful LOC=italynorth APP=plateful SUFFIX=tm7q
export ST=stplatefultm7q ENV=cae-plateful-std
export COSMOS=toufxxq6 COSMOS_RG=toufxxqtrades COSMOS_DB=appdb
export GH_OWNER=toufeeq-mt REPO=com769-plateful IMAGE_PREFIX=ghcr.io/toufeeq-mt/plateful

# connection strings go into variables quietly, never printed
STORAGE_CONN=$(az storage account show-connection-string -n $ST -g $RG -o tsv)
COSMOS_CONN=$(az cosmosdb keys list -n $COSMOS -g $COSMOS_RG --type connection-strings --query "connectionStrings[0].connectionString" -o tsv)
export STORAGE_CONN COSMOS_CONN
[ -n "$STORAGE_CONN" ] && [ -n "$COSMOS_CONN" ] && echo "env loaded for $APP ($LOC)" || echo "warning: a connection string came back empty"
