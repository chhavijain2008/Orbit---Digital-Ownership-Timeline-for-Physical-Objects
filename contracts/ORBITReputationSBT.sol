// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title ORBITReputationSBT
 * @notice Non-transferable Soulbound Reputation Credentials (ERC-721 + ERC-5192 locked semantics).
 * Credentials cannot be transferred between wallets, cannot be self-issued, and support
 * suspension and revocation by authorized issuing authorities.
 */
contract ORBITReputationSBT is ERC721, Ownable {
    enum CredentialStatus {
        ACTIVE,     // 0
        SUSPENDED,  // 1
        REVOKED     // 2
    }

    struct Credential {
        uint256 tokenId;
        address recipient;
        address issuer;
        string credentialType; // e.g. "VERIFIED_OWNER", "TRUSTED_SELLER", etc.
        string evidenceHash;   // Off-chain eligibility evidence digest (SHA-256 / Keccak-256 hex)
        uint256 issuedAt;
        uint256 updatedAt;
        CredentialStatus status;
        string statusReason;
    }

    uint256 private _nextTokenId;
    mapping(address => bool) public authorizedIssuers;
    mapping(uint256 => Credential) private _credentials;
    mapping(address => mapping(string => uint256)) private _holderCredentialToken;

    event IssuerUpdated(address indexed issuer, bool authorized);
    event Locked(uint256 tokenId); // ERC-5192 standard event
    event CredentialIssued(
        uint256 indexed tokenId,
        address indexed recipient,
        address indexed issuer,
        string credentialType,
        string evidenceHash,
        uint256 timestamp
    );
    event CredentialStatusChanged(
        uint256 indexed tokenId,
        CredentialStatus previousStatus,
        CredentialStatus newStatus,
        address indexed updatedBy,
        string reason,
        uint256 timestamp
    );

    modifier onlyIssuer() {
        require(authorizedIssuers[msg.sender] || msg.sender == owner(), "ORBIT SBT: caller is not an authorized issuer");
        _;
    }

    constructor() ERC721("ORBIT Reputation Soulbound", "ORBIT-SBT") Ownable(msg.sender) {
        _nextTokenId = 1;
        authorizedIssuers[msg.sender] = true;
        emit IssuerUpdated(msg.sender, true);
    }

    function setIssuer(address issuer, bool authorized) external onlyOwner {
        require(issuer != address(0), "ORBIT SBT: invalid issuer");
        authorizedIssuers[issuer] = authorized;
        emit IssuerUpdated(issuer, authorized);
    }

    /**
     * @notice Issue a non-transferable Soulbound credential. Self-issuance is strictly blocked.
     */
    function issueCredential(
        address recipient,
        string calldata credentialType,
        string calldata evidenceHash
    ) external onlyIssuer returns (uint256) {
        require(recipient != address(0), "ORBIT SBT: invalid recipient");
        require(recipient != msg.sender, "ORBIT SBT: self-issuance is prohibited");
        require(bytes(credentialType).length > 0, "ORBIT SBT: credentialType required");
        require(bytes(evidenceHash).length > 0, "ORBIT SBT: evidenceHash required");

        uint256 existingTokenId = _holderCredentialToken[recipient][credentialType];
        require(
            existingTokenId == 0 || _credentials[existingTokenId].status == CredentialStatus.REVOKED,
            "ORBIT SBT: active or suspended credential already held"
        );

        uint256 tokenId = _nextTokenId++;
        _safeMint(recipient, tokenId);

        _credentials[tokenId] = Credential({
            tokenId: tokenId,
            recipient: recipient,
            issuer: msg.sender,
            credentialType: credentialType,
            evidenceHash: evidenceHash,
            issuedAt: block.timestamp,
            updatedAt: block.timestamp,
            status: CredentialStatus.ACTIVE,
            statusReason: "Issued after verified eligibility review"
        });
        _holderCredentialToken[recipient][credentialType] = tokenId;

        emit Locked(tokenId);
        emit CredentialIssued(tokenId, recipient, msg.sender, credentialType, evidenceHash, block.timestamp);
        return tokenId;
    }

    function suspendCredential(uint256 tokenId, string calldata reason) external onlyIssuer {
        _requireOwned(tokenId);
        Credential storage cred = _credentials[tokenId];
        require(cred.status == CredentialStatus.ACTIVE, "ORBIT SBT: credential not active");
        CredentialStatus prev = cred.status;
        cred.status = CredentialStatus.SUSPENDED;
        cred.statusReason = reason;
        cred.updatedAt = block.timestamp;
        emit CredentialStatusChanged(tokenId, prev, CredentialStatus.SUSPENDED, msg.sender, reason, block.timestamp);
    }

    function reinstateCredential(uint256 tokenId, string calldata reason) external onlyIssuer {
        _requireOwned(tokenId);
        Credential storage cred = _credentials[tokenId];
        require(cred.status == CredentialStatus.SUSPENDED, "ORBIT SBT: credential not suspended");
        CredentialStatus prev = cred.status;
        cred.status = CredentialStatus.ACTIVE;
        cred.statusReason = reason;
        cred.updatedAt = block.timestamp;
        emit CredentialStatusChanged(tokenId, prev, CredentialStatus.ACTIVE, msg.sender, reason, block.timestamp);
    }

    function revokeCredential(uint256 tokenId, string calldata reason) external onlyIssuer {
        _requireOwned(tokenId);
        Credential storage cred = _credentials[tokenId];
        require(cred.status != CredentialStatus.REVOKED, "ORBIT SBT: already revoked");
        CredentialStatus prev = cred.status;
        cred.status = CredentialStatus.REVOKED;
        cred.statusReason = reason;
        cred.updatedAt = block.timestamp;
        emit CredentialStatusChanged(tokenId, prev, CredentialStatus.REVOKED, msg.sender, reason, block.timestamp);
    }

    /**
     * @notice ERC-5192: Soulbound tokens are permanently locked and non-transferable.
     */
    function locked(uint256 tokenId) external view returns (bool) {
        _requireOwned(tokenId);
        return true;
    }

    function getCredential(uint256 tokenId) external view returns (Credential memory) {
        _requireOwned(tokenId);
        return _credentials[tokenId];
    }

    function getTokenIdForHolder(address holder, string calldata credentialType) external view returns (uint256) {
        return _holderCredentialToken[holder][credentialType];
    }

    function nextTokenId() external view returns (uint256) {
        return _nextTokenId;
    }

    /**
     * @notice Block all wallet-to-wallet transfers while permitting minting.
     */
    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        address from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0)) {
            revert("ORBIT SBT: Soulbound credentials are non-transferable");
        }
        return super._update(to, tokenId, auth);
    }

    function approve(address, uint256) public pure override {
        revert("ORBIT SBT: Soulbound credentials cannot be approved for transfer");
    }

    function setApprovalForAll(address, bool) public pure override {
        revert("ORBIT SBT: Soulbound credentials cannot be approved for transfer");
    }
}
